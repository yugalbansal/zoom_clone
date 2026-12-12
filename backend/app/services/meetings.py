import re
import secrets
from datetime import timezone

from fastapi import HTTPException, status
from sqlalchemy import and_, exists, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.models.meeting import Meeting
from app.models.participant import Participant
from app.models.user import User, utcnow
from app.schemas.meeting import ScheduleMeetingRequest


def generate_meeting_code() -> str:
    # secrets, not random: codes act as the invite credential in phase 1,
    # so they should not be predictable from a seeded PRNG.
    return "".join(secrets.choice("0123456789") for _ in range(11))


def normalise_meeting_code(raw: str) -> str:
    """Accept '123 4567 8901', '123-4567-8901' or a pasted invite link."""
    if "code=" in raw:
        raw = raw.split("code=", 1)[1].split("&", 1)[0]
    digits = re.sub(r"\D", "", raw)
    if len(digits) != 11:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Enter a valid 11-digit meeting ID",
        )
    return digits


def _create_with_unique_code(db: Session, meeting: Meeting) -> Meeting:
    """Insert, retrying with a fresh code if the unique constraint fires.

    Correctness comes from the database constraint, not from hoping two
    generated codes never collide.
    """
    for _ in range(5):
        meeting.meeting_code = generate_meeting_code()
        db.add(meeting)
        try:
            db.commit()
            db.refresh(meeting)
            return meeting
        except IntegrityError:
            db.rollback()
    raise HTTPException(
        status.HTTP_500_INTERNAL_SERVER_ERROR,
        "Could not generate a unique meeting ID, please try again",
    )


def create_instant_meeting(db: Session, host: User, title: str | None) -> Meeting:
    meeting = Meeting(
        host_id=host.id,
        type="instant",
        title=(title or "").strip() or f"{host.name}'s Meeting",
        description="",
        start_time=utcnow(),
        duration_minutes=60,
        status="live",
    )
    return _create_with_unique_code(db, meeting)


def schedule_meeting(db: Session, host: User, payload: ScheduleMeetingRequest) -> Meeting:
    start_time = payload.start_time
    if start_time.tzinfo is not None:
        # Store naive UTC so comparisons with utcnow() are consistent.
        start_time = start_time.astimezone(timezone.utc).replace(tzinfo=None)
    if start_time <= utcnow():
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Start time must be in the future",
        )
    meeting = Meeting(
        host_id=host.id,
        type="scheduled",
        title=payload.title.strip(),
        description=payload.description.strip(),
        start_time=start_time,
        duration_minutes=payload.duration_minutes,
        status="scheduled",
    )
    return _create_with_unique_code(db, meeting)


def get_meeting_by_code(db: Session, raw_code: str) -> Meeting:
    code = normalise_meeting_code(raw_code)
    meeting = db.scalar(
        select(Meeting).options(joinedload(Meeting.host)).where(Meeting.meeting_code == code)
    )
    if meeting is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            "Meeting not found. Check the meeting ID and try again.",
        )
    return meeting


def list_upcoming(db: Session, user: User) -> list[Meeting]:
    return list(
        db.scalars(
            select(Meeting)
            .options(joinedload(Meeting.host))
            .where(
                Meeting.host_id == user.id,
                Meeting.type == "scheduled",
                Meeting.status == "scheduled",
                Meeting.start_time > utcnow(),
            )
            .order_by(Meeting.start_time.asc())
        )
    )


def list_recent(db: Session, user: User) -> list[Meeting]:
    """Meetings the user hosted that ended, plus meetings they joined."""
    joined = exists().where(
        Participant.meeting_id == Meeting.id,
        Participant.user_id == user.id,
    )
    return list(
        db.scalars(
            select(Meeting)
            .options(joinedload(Meeting.host))
            .where(
                or_(
                    and_(Meeting.host_id == user.id, Meeting.status.in_(("scheduled", "ended"))),
                    joined,
                ),
                Meeting.start_time <= utcnow(),
            )
            .order_by(Meeting.start_time.desc())
            .limit(20)
        )
    )


def join_meeting(db: Session, user: User, raw_code: str, display_name: str) -> Meeting:
    meeting = get_meeting_by_code(db, raw_code)
    if meeting.status == "ended":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This meeting has ended")

    # Rejoining (for example after a refresh) should not pile up duplicate
    # active participant rows for the same account.
    active = db.scalar(
        select(Participant).where(
            Participant.meeting_id == meeting.id,
            Participant.user_id == user.id,
            Participant.left_at.is_(None),
        )
    )
    if active is None:
        db.add(
            Participant(
                meeting_id=meeting.id,
                user_id=user.id,
                display_name=display_name.strip(),
                role="host" if meeting.host_id == user.id else "participant",
            )
        )
    if meeting.status == "scheduled" and meeting.host_id == user.id:
        meeting.status = "live"
    db.commit()
    db.refresh(meeting)
    return meeting


def leave_meeting(db: Session, user: User, raw_code: str) -> Meeting:
    meeting = get_meeting_by_code(db, raw_code)
    active = db.scalar(
        select(Participant)
        .where(
            Participant.meeting_id == meeting.id,
            Participant.user_id == user.id,
            Participant.left_at.is_(None),
        )
        .order_by(Participant.joined_at.desc())
    )
    if active is not None:
        active.left_at = utcnow()
    db.commit()
    db.refresh(meeting)
    return meeting


def end_meeting(db: Session, user: User, raw_code: str) -> Meeting:
    meeting = get_meeting_by_code(db, raw_code)
    if meeting.host_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the host can end this meeting")
    meeting.status = "ended"
    for participant in db.scalars(
        select(Participant).where(
            Participant.meeting_id == meeting.id, Participant.left_at.is_(None)
        )
    ):
        participant.left_at = utcnow()
    db.commit()
    db.refresh(meeting)
    return meeting


def list_active_participants(db: Session, raw_code: str) -> list[Participant]:
    meeting = get_meeting_by_code(db, raw_code)
    return list(
        db.scalars(
            select(Participant)
            .where(Participant.meeting_id == meeting.id, Participant.left_at.is_(None))
            .order_by(Participant.joined_at.asc())
        )
    )
