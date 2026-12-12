import hmac
import calendar
import re
import secrets
from datetime import timezone

from fastapi import HTTPException, status
from sqlalchemy import and_, exists, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.models.meeting import Meeting
from app.models.meeting_notes import MeetingFeedback, MeetingNote
from app.models.participant import Participant
from app.models.user import User, utcnow
from app.schemas.meeting import (
    ScheduleMeetingRequest,
    UpdateMeetingRequest,
    generate_passcode,
    invite_pwd,
    numeric_passcode,
)


def generate_meeting_code() -> str:
    # secrets, not random: codes act as the invite credential in phase 1,
    # so they should not be predictable from a seeded PRNG.
    return "".join(secrets.choice("0123456789") for _ in range(11))


def normalise_meeting_code(raw: str) -> str:
    """Accept '123 4567 8901', '123-4567-8901' or a pasted invite link
    (/join?code=..., /j/<id>?pwd=... or /meeting/<id>)."""
    if "code=" in raw:
        raw = raw.split("code=", 1)[1].split("&", 1)[0]
    else:
        path = re.search(r"/(?:j|meeting|s)/([\d\s-]+)", raw)
        if path:
            raw = path.group(1)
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


def _naive_utc(value):
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _recurrence_time(start, rule: str, every: int, index: int):
    """Calculate occurrences without drifting at month ends or DST offsets."""
    if rule == "daily":
        from datetime import timedelta

        return start + timedelta(days=every * index)
    if rule == "weekly":
        from datetime import timedelta

        return start + timedelta(weeks=every * index)
    month_index = start.year * 12 + (start.month - 1) + every * index
    year, month_offset = divmod(month_index, 12)
    month = month_offset + 1
    day = min(start.day, calendar.monthrange(year, month)[1])
    return start.replace(year=year, month=month, day=day)


def create_instant_meeting(db: Session, host: User, title: str | None) -> Meeting:
    meeting = Meeting(
        host_id=host.id,
        type="instant",
        title=(title or "").strip() or f"{host.name}'s Meeting",
        description="",
        start_time=utcnow(),
        duration_minutes=60,
        status="live",
        # Zoom protects instant meetings with a passcode by default; the
        # invite link carries it, so link joiners are never asked.
        passcode=generate_passcode(),
    )
    return _create_with_unique_code(db, meeting)


def _security_fields(payload: ScheduleMeetingRequest) -> dict:
    passcode = ""
    if payload.passcode_enabled:
        passcode = payload.passcode.strip() or generate_passcode()
    return {
        "passcode": passcode,
        "waiting_room_enabled": bool(payload.waiting_room),
        "host_video_on": bool(payload.host_video_on),
        "participant_video_on": bool(payload.participant_video_on),
        "chat_enabled": bool(payload.chat_enabled),
        "join_anytime": bool(payload.join_anytime),
        "mute_on_entry": bool(payload.mute_on_entry),
        "auto_record": bool(payload.auto_record),
        "invitees": payload.invitees or "",
    }


def schedule_meeting(db: Session, host: User, payload: ScheduleMeetingRequest) -> Meeting:
    """Create a scheduled meeting, plus its recurring occurrences if asked.

    Returns the first occurrence; later occurrences are separate meetings
    linked by recurrence_parent_id so each can be started/ended on its own.
    """
    start_time = _naive_utc(payload.start_time)
    if start_time <= utcnow():
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Start time must be in the future",
        )
    security = _security_fields(payload)
    rule = payload.recurrence or ""
    rule_text = (
        f"{rule}x{payload.recurrence_every}/n{payload.recurrence_count}" if rule else ""
    )
    first = Meeting(
        host_id=host.id,
        type="scheduled",
        title=payload.title.strip(),
        description=payload.description.strip(),
        start_time=start_time,
        duration_minutes=payload.duration_minutes,
        status="scheduled",
        recurrence_rule=rule_text,
        **security,
    )
    created = _create_with_unique_code(db, first)
    if rule and payload.recurrence_count > 1:
        parent_id = created.id
        created.recurrence_parent_id = parent_id
        for index in range(1, payload.recurrence_count):
            _create_with_unique_code(
                db,
                Meeting(
                    host_id=host.id,
                    type="scheduled",
                    title=payload.title.strip(),
                    description=payload.description.strip(),
                    start_time=_recurrence_time(
                        start_time, rule, payload.recurrence_every, index
                    ),
                    duration_minutes=payload.duration_minutes,
                    status="scheduled",
                    recurrence_rule=rule_text,
                    recurrence_parent_id=parent_id,
                    **security,
                ),
            )
        created.recurrence_parent_id = parent_id
        db.commit()
        db.refresh(created)
    return created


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


def update_meeting(db: Session, user: User, raw_code: str, payload: UpdateMeetingRequest) -> Meeting:
    meeting = get_meeting_by_code(db, raw_code)
    if meeting.host_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the host can edit this meeting")
    if meeting.status == "ended":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This meeting has ended")
    data = payload.model_dump(exclude_unset=True)
    if "title" in data and data["title"] is not None:
        meeting.title = data["title"].strip()
    if "description" in data and data["description"] is not None:
        meeting.description = data["description"]
    if "start_time" in data and data["start_time"] is not None:
        new_start = _naive_utc(data["start_time"])
        if meeting.status == "scheduled" and new_start <= utcnow():
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, "Start time must be in the future"
            )
        meeting.start_time = new_start
    if "duration_minutes" in data and data["duration_minutes"] is not None:
        meeting.duration_minutes = data["duration_minutes"]
    # Passcode: explicit toggle, an edited value, or generated when enabling.
    if data.get("passcode_enabled") is False:
        meeting.passcode = ""
    elif data.get("passcode_enabled") is True:
        meeting.passcode = (data.get("passcode") or "").strip() or meeting.passcode or generate_passcode()
    elif "passcode" in data and data["passcode"] is not None:
        meeting.passcode = data["passcode"].strip()
    for field, attr in (
        ("waiting_room", "waiting_room_enabled"),
        ("host_video_on", "host_video_on"),
        ("participant_video_on", "participant_video_on"),
        ("chat_enabled", "chat_enabled"),
        ("join_anytime", "join_anytime"),
        ("mute_on_entry", "mute_on_entry"),
        ("auto_record", "auto_record"),
    ):
        if field in data and data[field] is not None:
            setattr(meeting, attr, bool(data[field]))
    if "invitees" in data and data["invitees"] is not None:
        meeting.invitees = data["invitees"]
    db.commit()
    db.refresh(meeting)
    return meeting


def delete_meeting(db: Session, user: User, raw_code: str) -> Meeting:
    meeting = get_meeting_by_code(db, raw_code)
    if meeting.host_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the host can delete this meeting")
    if meeting.status == "live":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "End the meeting before deleting it",
        )
    db.delete(meeting)
    db.commit()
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


def passcode_ok(meeting: Meeting, supplied: str = "", pwd: str = "") -> bool:
    """True when the meeting has no passcode, or the joiner gave the
    passcode, its numeric form, or the invite link's pwd token."""
    if not meeting.passcode:
        return True
    supplied = (supplied or "").strip()
    pwd = (pwd or "").strip()
    if supplied and (
        hmac.compare_digest(supplied, meeting.passcode)
        or hmac.compare_digest(supplied, numeric_passcode(meeting))
    ):
        return True
    return bool(pwd) and hmac.compare_digest(pwd, invite_pwd(meeting))


def _check_passcode(meeting: Meeting, supplied: str, *, is_host: bool, pwd: str = "") -> None:
    if is_host or passcode_ok(meeting, supplied, pwd):
        return
    raise HTTPException(
        status.HTTP_403_FORBIDDEN,
        "Incorrect meeting passcode" if (supplied or pwd) else "This meeting requires a passcode",
    )


def is_active_participant(db: Session, meeting: Meeting, user: User) -> bool:
    """In the meeting right now and admitted (not waiting)."""
    return db.scalar(
        select(Participant.id).where(
            Participant.meeting_id == meeting.id,
            Participant.user_id == user.id,
            Participant.left_at.is_(None),
            Participant.admission == "admitted",
        )
    ) is not None


def has_participated(db: Session, meeting: Meeting, user: User) -> bool:
    """Has a participant row for this meeting (current or past)."""
    return db.scalar(
        select(Participant.id).where(
            Participant.meeting_id == meeting.id,
            Participant.user_id == user.id,
        )
    ) is not None


def _is_waiting(db: Session, meeting_id: int, user_id: int) -> bool:
    row = db.scalar(
        select(Participant).where(
            Participant.meeting_id == meeting_id,
            Participant.user_id == user_id,
            Participant.left_at.is_(None),
            Participant.admission == "waiting",
        )
    )
    return row is not None


def join_meeting(
    db: Session,
    user: User,
    raw_code: str,
    display_name: str,
    passcode: str = "",
    pwd: str = "",
) -> tuple[Meeting, bool]:
    """Join (or rejoin). Returns (meeting, is_waiting).

    Waiting-room meetings put non-hosts in as `waiting`: they have a
    participant row but may not open the live socket until the host admits
    them (enforced again on the WebSocket handshake).
    """
    meeting = get_meeting_by_code(db, raw_code)
    if meeting.status == "ended":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This meeting has ended")

    is_host = meeting.host_id == user.id
    active = db.scalar(
        select(Participant).where(
            Participant.meeting_id == meeting.id,
            Participant.user_id == user.id,
            Participant.left_at.is_(None),
        )
    )
    # Someone already in the meeting (a page refresh, or the room page
    # re-confirming the join) was checked when they first came in.
    if active is None:
        _check_passcode(meeting, passcode, is_host=is_host, pwd=pwd)
    if meeting.locked and not is_host and active is None:
        raise HTTPException(status.HTTP_423_LOCKED, "This meeting is locked")
    # As in Zoom, a scheduled meeting opens when the host starts it (even
    # early), or at any time when "join before host" is on.
    if meeting.type == "scheduled" and not is_host:
        if meeting.status == "scheduled" and not meeting.join_anytime:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Please wait for the host to start this meeting")
    if active is None:
        admission = "admitted"
        if meeting.waiting_room_enabled and not is_host:
            admission = "waiting"
        db.add(
            Participant(
                meeting_id=meeting.id,
                user_id=user.id,
                display_name=display_name.strip(),
                role="host" if is_host else "participant",
                admission=admission,
            )
        )
    if meeting.status == "scheduled" and (is_host or meeting.join_anytime):
        meeting.status = "live"
    db.commit()
    db.refresh(meeting)
    return meeting, _is_waiting(db, meeting.id, user.id)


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
    """Admitted participants only — waiting-room rows stay out of the list
    until the host admits them (the host sees them via the WS event)."""
    meeting = get_meeting_by_code(db, raw_code)
    return list(
        db.scalars(
            select(Participant)
            .where(
                Participant.meeting_id == meeting.id,
                Participant.left_at.is_(None),
                Participant.admission == "admitted",
            )
            .order_by(Participant.joined_at.asc())
        )
    )


def list_waiting_participants(db: Session, raw_code: str) -> list[Participant]:
    meeting = get_meeting_by_code(db, raw_code)
    return list(
        db.scalars(
            select(Participant)
            .where(
                Participant.meeting_id == meeting.id,
                Participant.left_at.is_(None),
                Participant.admission == "waiting",
            )
            .order_by(Participant.joined_at.asc())
        )
    )


def mark_disconnected(db: Session, meeting_id: int, user_id: int) -> None:
    """WS disconnect cleanup: close the active row unless the user still
    has another live connection (caller checks the registry first)."""
    active = db.scalar(
        select(Participant).where(
            Participant.meeting_id == meeting_id,
            Participant.user_id == user_id,
            Participant.left_at.is_(None),
        )
    )
    if active is not None:
        active.left_at = utcnow()
        db.commit()


def _ensure_member(db: Session, meeting: Meeting, user: User) -> None:
    """Notes and feedback are for the host and people who joined."""
    if meeting.host_id == user.id:
        return
    joined = db.scalar(
        select(Participant.id).where(
            Participant.meeting_id == meeting.id, Participant.user_id == user.id
        )
    )
    if joined is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Join this meeting first")


def get_note(db: Session, user: User, raw_code: str) -> tuple[Meeting, MeetingNote | None]:
    meeting = get_meeting_by_code(db, raw_code)
    _ensure_member(db, meeting, user)
    note = db.scalar(
        select(MeetingNote).where(
            MeetingNote.meeting_id == meeting.id, MeetingNote.user_id == user.id
        )
    )
    return meeting, note


def save_note(db: Session, user: User, raw_code: str, content: str, transcript: str) -> tuple[Meeting, MeetingNote]:
    meeting, note = get_note(db, user, raw_code)
    if note is None:
        note = MeetingNote(meeting_id=meeting.id, user_id=user.id)
        db.add(note)
    note.content = content
    note.transcript = transcript
    note.updated_at = utcnow()
    db.commit()
    db.refresh(note)
    return meeting, note


def list_notes(db: Session, user: User) -> list[tuple[Meeting, MeetingNote]]:
    rows = db.execute(
        select(Meeting, MeetingNote)
        .join(MeetingNote, MeetingNote.meeting_id == Meeting.id)
        .where(MeetingNote.user_id == user.id)
        .order_by(MeetingNote.updated_at.desc())
    ).all()
    return [(meeting, note) for meeting, note in rows]


def add_feedback(db: Session, user: User, raw_code: str, rating: str, comment: str) -> MeetingFeedback:
    meeting = get_meeting_by_code(db, raw_code)
    _ensure_member(db, meeting, user)
    feedback = MeetingFeedback(
        meeting_id=meeting.id, user_id=user.id, rating=rating, comment=comment.strip()
    )
    db.add(feedback)
    db.commit()
    db.refresh(feedback)
    return feedback
