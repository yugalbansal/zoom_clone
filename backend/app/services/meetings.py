import hashlib
import hmac
import calendar
import re
import secrets
from datetime import timezone

from fastapi import HTTPException, status
from sqlalchemy import and_, delete, exists, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.models.meeting import Meeting
from app.models.meeting_notes import MeetingFeedback, MeetingNote
from app.models.participant import MeetingRemoval, Participant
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
    from app.services import settings as settings_service

    host_settings = settings_service.get_settings(host)
    meeting = Meeting(
        host_id=host.id,
        type="instant",
        title=(title or "").strip() or f"{host.name}'s Meeting",
        description="",
        start_time=utcnow(),
        duration_minutes=60,
        status="live",
        last_started_at=utcnow(),
        # Zoom protects instant meetings with a passcode by default; the
        # invite link carries it, so link joiners are never asked. The
        # host's settings can turn that (and the other defaults) off.
        passcode=generate_passcode() if host_settings["passcode_default"] else "",
        waiting_room_enabled=bool(host_settings["waiting_room_default"]),
        host_video_on=bool(host_settings["host_video_default"]),
        participant_video_on=bool(host_settings["participant_video_default"]),
        chat_enabled=bool(host_settings["chat_default"]),
        join_anytime=bool(host_settings["join_before_host_default"]),
        mute_on_entry=bool(host_settings["mute_on_entry_default"]),
        notes_enabled=bool(host_settings["notes_transcribe"]),
        ai_summary_enabled=bool(host_settings["ai_summary_default"]),
        ai_questions_enabled=bool(host_settings["ai_questions_default"]),
    )
    if host_settings["use_pmi_instant"] and host.personal_meeting_code:
        existing = db.scalar(
            select(Meeting).where(Meeting.meeting_code == host.personal_meeting_code)
        )
        if existing is not None:
            if existing.status == "live":
                return existing
            # Revive the personal room as a fresh instant meeting.
            db.execute(delete(Participant).where(Participant.meeting_id == existing.id))
            db.execute(delete(MeetingRemoval).where(MeetingRemoval.meeting_id == existing.id))
            existing.type = "instant"
            existing.title = meeting.title
            existing.start_time = meeting.start_time
            existing.status = "live"
            existing.last_started_at = meeting.last_started_at
            existing.deleted_at = None
            for field in (
                "passcode", "waiting_room_enabled", "host_video_on",
                "participant_video_on", "chat_enabled", "join_anytime",
                "mute_on_entry", "notes_enabled", "ai_summary_enabled",
                "ai_questions_enabled",
            ):
                setattr(existing, field, getattr(meeting, field))
            db.commit()
            db.refresh(existing)
            return existing
        meeting.meeting_code = host.personal_meeting_code
        db.add(meeting)
        db.commit()
        db.refresh(meeting)
        return meeting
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
        "notes_enabled": bool(payload.notes_enabled),
        "ai_summary_enabled": bool(payload.ai_summary_enabled),
        "ai_questions_enabled": bool(payload.ai_questions_enabled),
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
    # Fields the caller did not send fall back to the host's settings
    # defaults, so API clients and the schedule form behave the same.
    from app.services import settings as settings_service

    host_settings = settings_service.get_settings(host)
    sent = payload.model_fields_set
    fallbacks = {
        "passcode_enabled": "passcode_default",
        "waiting_room": "waiting_room_default",
        "host_video_on": "host_video_default",
        "participant_video_on": "participant_video_default",
        "chat_enabled": "chat_default",
        "join_anytime": "join_before_host_default",
        "mute_on_entry": "mute_on_entry_default",
        "notes_enabled": "notes_transcribe",
        "ai_summary_enabled": "ai_summary_default",
        "ai_questions_enabled": "ai_questions_default",
        "use_personal_code": "use_pmi_schedule",
    }
    for field, setting_key in fallbacks.items():
        if field not in sent:
            setattr(payload, field, bool(host_settings[setting_key]))
    if "duration_minutes" not in sent:
        payload.duration_minutes = int(host_settings["scheduler_default_duration"])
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
    if payload.use_personal_code and host.personal_meeting_code:
        # Personal Meeting ID: the host's standing room code. One meeting
        # row owns the code; an ended personal meeting is revived with the
        # new schedule instead of inserting a duplicate code.
        existing = db.scalar(
            select(Meeting).where(Meeting.meeting_code == host.personal_meeting_code)
        )
        if existing is not None and existing.status != "ended":
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "Your Personal Meeting ID already has a scheduled or live meeting",
            )
        if existing is not None:
            # A revived personal meeting is a new incarnation: people
            # from the previous one must not keep details/notes access
            # to it without joining again.
            db.execute(delete(Participant).where(Participant.meeting_id == existing.id))
            db.execute(delete(MeetingNote).where(MeetingNote.meeting_id == existing.id))
            db.execute(delete(MeetingFeedback).where(MeetingFeedback.meeting_id == existing.id))
            db.execute(delete(MeetingRemoval).where(MeetingRemoval.meeting_id == existing.id))
            existing.title = first.title
            existing.description = first.description
            existing.start_time = first.start_time
            existing.duration_minutes = first.duration_minutes
            existing.status = "scheduled"
            existing.recurrence_rule = first.recurrence_rule
            for key, value in security.items():
                setattr(existing, key, value)
            db.commit()
            db.refresh(existing)
            created = existing
        else:
            first.meeting_code = host.personal_meeting_code
            db.add(first)
            db.commit()
            db.refresh(first)
            created = first
    else:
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
    if meeting.deleted_at is not None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Meeting not found")
    if meeting.status == "ended":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This meeting has ended")
    if meeting.status == "live" and (
        payload.start_time is not None or payload.duration_minutes is not None
    ):
        # A meeting in progress has no schedule left to move; its other
        # settings (passcode, waiting room, ...) stay editable.
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This meeting has already started")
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


# Zoom expires a scheduled meeting ID 30 days after its scheduled
# time or last start; restarting inside the window extends it.
MEETING_EXPIRY_DAYS = 30


def meeting_expired(meeting: Meeting) -> bool:
    """True when a scheduled meeting's ID has expired (30 days)."""
    if meeting.type != "scheduled" or meeting.status == "live":
        return False
    from datetime import timedelta

    reference = meeting.last_started_at or meeting.start_time
    return utcnow() > reference + timedelta(days=MEETING_EXPIRY_DAYS)


def meeting_restartable(meeting: Meeting) -> bool:
    """An ended scheduled meeting the host may start again."""
    return (
        meeting.type == "scheduled"
        and meeting.status == "ended"
        and meeting.deleted_at is None
        and not meeting_expired(meeting)
    )


def _restart_meeting(db: Session, meeting: Meeting) -> None:
    """Start a fresh session of an ended scheduled meeting.

    Stale participant rows close and prior-session removals clear, so
    the new session starts clean (the passcode stays the same; the
    host can rotate it by removing someone, as before).
    """
    from app.services import signaling

    now = utcnow()
    meeting.status = "live"
    meeting.last_started_at = now
    for participant in db.scalars(
        select(Participant).where(
            Participant.meeting_id == meeting.id, Participant.left_at.is_(None)
        )
    ):
        participant.left_at = now
    db.execute(delete(MeetingRemoval).where(MeetingRemoval.meeting_id == meeting.id))
    signaling.registry.forget_meeting(meeting.meeting_code)
    db.commit()


def delete_meeting(db: Session, user: User, raw_code: str) -> Meeting:
    meeting = get_meeting_by_code(db, raw_code)
    if meeting.host_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the host can delete this meeting")
    if meeting.deleted_at is not None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Meeting not found")
    if meeting.status == "live":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "End the meeting before deleting it",
        )
    # Soft delete: the meeting disappears for the host and its link
    # dies, but participants keep their history (and notes).
    meeting.deleted_at = utcnow()
    db.commit()
    from app.services import signaling

    signaling.registry.forget_meeting(meeting.meeting_code)
    return meeting


def list_upcoming(db: Session, user: User) -> list[Meeting]:
    """Zoom's Upcoming: the host's live and not-yet-started meetings,
    including scheduled meetings whose time passed without starting."""
    meetings = db.scalars(
        select(Meeting)
        .options(joinedload(Meeting.host))
        .where(
            Meeting.host_id == user.id,
            Meeting.deleted_at.is_(None),
            Meeting.status.in_(("scheduled", "live")),
        )
        .order_by(Meeting.start_time.asc())
    )
    return [meeting for meeting in meetings if not meeting_expired(meeting)]


def list_recent(db: Session, user: User) -> list[Meeting]:
    """Zoom's Previous: meetings that already happened.

    The host's ended (and expired) meetings plus anything the user
    joined. Deleted meetings vanish for the host but stay in a
    participant's history; a live meeting the host is running belongs
    to Upcoming, not here.
    """
    joined = exists().where(
        Participant.meeting_id == Meeting.id,
        Participant.user_id == user.id,
        Participant.admission == "admitted",
    )
    removed = exists().where(
        MeetingRemoval.meeting_id == Meeting.id,
        MeetingRemoval.user_id == user.id,
    )
    candidates = db.scalars(
        select(Meeting)
        .options(joinedload(Meeting.host))
        .where(
            or_(Meeting.host_id == user.id, joined),
            ~removed,
        )
    )
    previous: list[Meeting] = []
    for meeting in candidates:
        if meeting.host_id == user.id:
            if meeting.deleted_at is not None:
                continue
            if meeting.status == "live":
                continue
            if meeting.status == "scheduled" and not meeting_expired(meeting):
                continue
        previous.append(meeting)
    previous.sort(
        key=lambda meeting: meeting.last_started_at or meeting.start_time,
        reverse=True,
    )
    return previous[:20]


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


def _passcode_fingerprint(meeting: Meeting) -> str:
    return hashlib.sha256((meeting.passcode or "").encode()).hexdigest()


def passcode_already_verified(db: Session, meeting: Meeting, user: User) -> bool:
    """Active row admitted under the *current* passcode.

    Lets the same browser re-confirm a join without re-typing the
    passcode, while a rotation (which changes the fingerprint)
    forces everyone without a live socket to prove the new one.
    """
    row = db.scalar(
        select(Participant).where(
            Participant.meeting_id == meeting.id,
            Participant.user_id == user.id,
            Participant.left_at.is_(None),
        )
    )
    return bool(
        row is not None
        and row.passcode_hash
        and hmac.compare_digest(row.passcode_hash, _passcode_fingerprint(meeting))
    )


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


def is_removed(db: Session, meeting: Meeting, user: User) -> bool:
    """Host removed this account from the meeting (persisted)."""
    if meeting.host_id == user.id:
        return False
    from app.services import signaling

    if signaling.registry.is_removed(meeting.meeting_code, user.id):
        return True
    return db.scalar(
        select(MeetingRemoval.id).where(
            MeetingRemoval.meeting_id == meeting.id,
            MeetingRemoval.user_id == user.id,
        )
    ) is not None


def record_removal(db: Session, meeting: Meeting, user_id: int) -> str:
    """Persist a host removal and rotate the passcode.

    Rotation matters as much as the removal row: the removed person
    may have learned the passcode or invite link while inside, and a
    fresh guest/account identity must not be able to reuse them.
    Returns the new passcode so the host can share a fresh invite.
    """
    # Host setting "allow removed participants to rejoin": the removal
    # lasts only for this session and the passcode is left alone, so
    # the person can come back with the same invite (Zoom behaviour).
    from app.services import settings as settings_service

    if settings_service.settings_for_user_id(db, meeting.host_id)["allow_removed_rejoin"]:
        return meeting.passcode
    existing = db.scalar(
        select(MeetingRemoval).where(
            MeetingRemoval.meeting_id == meeting.id,
            MeetingRemoval.user_id == user_id,
        )
    )
    if existing is None:
        db.add(MeetingRemoval(meeting_id=meeting.id, user_id=user_id))
    meeting.passcode = generate_passcode()
    db.commit()
    db.refresh(meeting)
    return meeting.passcode


def has_live_peer(meeting_code: str, user_id: int) -> bool:
    """True while this account holds a live socket in the room."""
    from app.services import signaling

    return any(
        peer.user_id == user_id for peer in signaling.registry.peers(meeting_code)
    )


def _live_room_flag(meeting: Meeting, room_attr: str, db_value: bool) -> bool:
    """Live room override (co-host session settings) or the DB value."""
    from app.services import signaling

    room = signaling.registry.room(meeting.meeting_code)
    if room is not None:
        value = getattr(room, room_attr, None)
        if value is not None:
            return bool(value)
    return bool(db_value)


def has_participated(db: Session, meeting: Meeting, user: User) -> bool:
    """Was admitted to this meeting (current or past), not removed.

    Waiting-room-only and removed users do not count: they never saw
    the meeting, so its details stay closed to them.
    """
    if is_removed(db, meeting, user):
        return False
    return db.scalar(
        select(Participant.id).where(
            Participant.meeting_id == meeting.id,
            Participant.user_id == user.id,
            Participant.admission == "admitted",
        )
    ) is not None


def _is_waiting(db: Session, meeting_id: int, user_id: int, meeting_code: str = "") -> bool:
    # A live socket held in the waiting room counts even if its DB row
    # still says admitted (the host enabled the waiting room after the
    # REST join but before the socket connected).
    if meeting_code:
        from app.services import signaling

        if any(
            peer.user_id == user_id and peer.admission == "waiting"
            for peer in signaling.registry.peers(meeting_code)
        ):
            return True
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
    if meeting.deleted_at is not None:
        raise HTTPException(
            status.HTTP_410_GONE, "This meeting was deleted by the host"
        )
    if meeting_expired(meeting):
        raise HTTPException(status.HTTP_410_GONE, "This meeting has expired")
    is_host = meeting.host_id == user.id
    if meeting.status == "ended":
        if meeting_restartable(meeting) and (is_host or meeting.join_anytime):
            _restart_meeting(db, meeting)
        elif meeting_restartable(meeting):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                "This meeting has ended. Ask the host to start it again.",
            )
        else:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "This meeting has ended")
    # Host setting: only signed-in accounts may join (guests refused).
    if not is_host and (user.email or "").endswith("@guest.invalid"):
        from app.services import settings as settings_service

        if settings_service.settings_for_user_id(db, meeting.host_id)["authenticated_only_join"]:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Only signed-in users can join this meeting",
            )
    if is_removed(db, meeting, user):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "You have been removed from this meeting by the host",
        )
    # As in Zoom, a scheduled meeting opens when the host starts it (even
    # early), or at any time when "join before host" is on. This check
    # runs before the passcode so an unstarted meeting cannot be used
    # as a passcode-guessing oracle.
    if meeting.type == "scheduled" and not is_host:
        if meeting.status == "scheduled" and not meeting.join_anytime:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Please wait for the host to start this meeting")
    active = db.scalar(
        select(Participant).where(
            Participant.meeting_id == meeting.id,
            Participant.user_id == user.id,
            Participant.left_at.is_(None),
        )
    )
    # An active participant row alone does not prove the person is in
    # the meeting: a REST join that never opened a socket leaves one
    # behind. Only a live socket skips re-checks (a refresh while the
    # old connection is still registered). Everyone else is checked
    # against the *current* passcode and lock state, so rotating the
    # passcode or locking the meeting takes effect immediately.
    live = has_live_peer(meeting.meeting_code, user.id)
    waiting_enabled = _live_room_flag(
        meeting, "waiting_room_enabled", bool(meeting.waiting_room_enabled)
    )
    locked = _live_room_flag(meeting, "locked", bool(meeting.locked))
    # A participant whose connection dropped (rather than who chose
    # Leave) gets a short grace window to reconnect to a locked
    # meeting; the passcode and removal checks above still apply.
    from app.services import signaling

    in_grace = signaling.registry.drop_within_grace(
        meeting.meeting_code, user.id, get_settings().reconnect_grace_seconds
    )
    if not live:
        if not passcode_already_verified(db, meeting, user):
            _check_passcode(meeting, passcode, is_host=is_host, pwd=pwd)
        if locked and not is_host and not in_grace:
            raise HTTPException(status.HTTP_423_LOCKED, "This meeting is locked")
    if active is None:
        admission = "waiting" if waiting_enabled and not is_host and not in_grace else "admitted"
        db.add(
            Participant(
                meeting_id=meeting.id,
                user_id=user.id,
                display_name=display_name.strip(),
                role="host" if is_host else "participant",
                admission=admission,
                passcode_hash=_passcode_fingerprint(meeting),
            )
        )
    else:
        active.display_name = display_name.strip()
        active.role = "host" if is_host else "participant"
        active.passcode_hash = _passcode_fingerprint(meeting)
        if not live and not is_host and waiting_enabled and not in_grace:
            active.admission = "waiting"
        if in_grace:
            active.admission = "admitted"
    if meeting.status == "scheduled" and (is_host or meeting.join_anytime):
        meeting.status = "live"
        meeting.last_started_at = utcnow()
    db.commit()
    db.refresh(meeting)
    return meeting, _is_waiting(db, meeting.id, user.id, meeting.meeting_code)


def leave_meeting(db: Session, user: User, raw_code: str) -> Meeting:
    meeting = get_meeting_by_code(db, raw_code)
    # Leaving returns the meeting details, so it needs the same
    # membership bar as reading them; otherwise any account could
    # "leave" a meeting it never joined and read its description.
    if meeting.host_id != user.id and not has_participated(db, meeting, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Join this meeting first")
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
    # A deliberate Leave earns no reconnect grace in a locked meeting.
    from app.services import signaling

    signaling.registry.clear_drop(meeting.meeting_code, user.id)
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


def reconcile_stale_live_meetings(
    db: Session, *, stale_after_minutes: int = 30
) -> int:
    """End meetings still marked live after their room is gone.

    Rooms live in process memory, so a restart (deploy, crash) strands
    meetings whose host never came back: the row says "live" forever
    and the dashboard offers Join on a meeting nobody is in. A live
    meeting with no connected peers whose last activity (latest join,
    last start, scheduled start) is older than the threshold is ended
    and its open participant rows are closed. Recently active
    meetings are left alone so participants can reconnect after a
    restart. Returns how many meetings were ended.
    """
    from datetime import timedelta

    from app.services import signaling

    now = utcnow()
    cutoff = now - timedelta(minutes=stale_after_minutes)
    ended = 0
    for meeting in db.scalars(select(Meeting).where(Meeting.status == "live")):
        if signaling.registry.peers(meeting.meeting_code):
            continue
        last_join = db.scalar(
            select(Participant.joined_at)
            .where(Participant.meeting_id == meeting.id)
            .order_by(Participant.joined_at.desc())
            .limit(1)
        )
        # Activity means someone was actually in the meeting: the
        # latest join or (re)start. created_at is only a fallback for
        # rows with neither, since a meeting can be created long
        # before (or after) it runs.
        activity = [
            stamp
            for stamp in (last_join, meeting.last_started_at)
            if stamp is not None
        ]
        last_activity = max(activity) if activity else (meeting.start_time or meeting.created_at)
        if last_activity > cutoff:
            continue
        meeting.status = "ended"
        for participant in db.scalars(
            select(Participant).where(
                Participant.meeting_id == meeting.id, Participant.left_at.is_(None)
            )
        ):
            participant.left_at = last_activity
        signaling.registry.forget_meeting(meeting.meeting_code)
        ended += 1
    if ended:
        db.commit()
    return ended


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
    """Notes and feedback are for the host and people who were admitted.

    A waiting-room row is not membership, and a removed participant
    loses access at removal; past admitted participants keep it so
    notes and feedback still work after leaving.
    """
    if meeting.host_id == user.id:
        return
    if not has_participated(db, meeting, user):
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
    # The host's notes permission is enforced here, not just by hiding
    # the panel: the scheduled default applies before the room exists,
    # the live room's toggle afterwards.
    if meeting.host_id != user.id:
        from app.services import signaling

        room = signaling.registry.room(meeting.meeting_code)
        notes_allowed = (
            room.permissions.get("notes", True)
            if room is not None
            else bool(getattr(meeting, "notes_enabled", 1))
        )
        if not notes_allowed:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "The host has turned off My Notes"
            )
    if note is None:
        note = MeetingNote(meeting_id=meeting.id, user_id=user.id)
        db.add(note)
    # Host setting: participants may take notes without keeping a
    # transcript when transcription is not allowed for them.
    if meeting.host_id != user.id:
        from app.services import settings as settings_service

        if not settings_service.settings_for_user_id(db, meeting.host_id)[
            "notes_transcription_allowed"
        ]:
            transcript = note.transcript or ""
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
    # Host setting: the end-of-meeting feedback survey can be off.
    from app.services import settings as settings_service

    if not settings_service.settings_for_user_id(db, meeting.host_id)["feedback_survey"]:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "The host has turned off the feedback survey"
        )
    existing = db.scalar(
        select(MeetingFeedback).where(
            MeetingFeedback.meeting_id == meeting.id,
            MeetingFeedback.user_id == user.id,
        )
    )
    if existing is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "You already gave feedback for this meeting"
        )
    feedback = MeetingFeedback(
        meeting_id=meeting.id, user_id=user.id, rating=rating, comment=comment.strip()
    )
    db.add(feedback)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, "You already gave feedback for this meeting"
        )
    db.refresh(feedback)
    return feedback
