import base64
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta

from typing import Literal, Annotated

from pydantic import BaseModel, Field, StringConstraints, field_validator

from app.core.config import get_settings
from app.models.meeting import Meeting
from app.models.user import User

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _clean_single_line(value: str) -> str:
    """Strip control characters (incl. CR/LF) from one-line text.

    Titles and names flow into calendar exports and page headings;
    embedded newlines there are a header-injection vector, never
    legitimate content.
    """
    cleaned = "".join(ch if ch >= " " and ch != "\x7f" else " " for ch in value or "")
    return re.sub(r"\s+", " ", cleaned).strip()


def _clean_multiline(value: str) -> str:
    cleaned = "".join(
        ch if (ch >= " " and ch != "\x7f") or ch in "\n\t" else " " for ch in value or ""
    )
    return cleaned.replace("\r\n", "\n").replace("\r", "\n").strip()


def _validate_passcode(value: str) -> str:
    value = (value or "").strip()
    if value and (len(value) < 6 or not value.isalnum()):
        raise ValueError("Passcode must be at least 6 letters or numbers")
    return value


def _normalise_invitees(raw: str) -> str:
    """Split on commas/semicolons/spaces, keep plausible emails, lowercase."""
    parts = re.split(r"[,\s;]+", raw or "")
    seen: list[str] = []
    for part in parts:
        value = part.strip().lower()
        if value and EMAIL_RE.match(value) and value not in seen:
            seen.append(value)
    return ",".join(seen[:50])


class InstantMeetingRequest(BaseModel):
    title: str | None = Field(default=None, max_length=200)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str | None) -> str | None:
        return _clean_single_line(value) if isinstance(value, str) else value


class ScheduleMeetingRequest(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    description: str = Field(default="", max_length=2000)
    start_time: datetime
    duration_minutes: int = Field(default=30, ge=5, le=1440)
    # Security / admission options from the schedule form.
    passcode_enabled: bool = True
    passcode: str = Field(default="", max_length=16)
    waiting_room: bool = False
    host_video_on: bool = False
    participant_video_on: bool = False
    chat_enabled: bool = True
    join_anytime: bool = False
    mute_on_entry: bool = False
    auto_record: bool = False
    notes_enabled: bool = True
    ai_summary_enabled: bool = True
    ai_questions_enabled: bool = True
    use_personal_code: bool = False
    invitees: str = Field(default="", max_length=2000)
    # Recurring series: "daily" | "weekly" | "monthly", every N, N times.
    recurrence: str = Field(default="", max_length=16)
    recurrence_every: int = Field(default=1, ge=1, le=12)
    recurrence_count: int = Field(default=4, ge=1, le=52)

    @field_validator("invitees")
    @classmethod
    def normalise_invitees(cls, value: str) -> str:
        return _normalise_invitees(value)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        return _clean_single_line(value)

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str) -> str:
        return _clean_multiline(value)

    @field_validator("passcode")
    @classmethod
    def strip_passcode(cls, value: str) -> str:
        return _validate_passcode(value)

    @field_validator("recurrence")
    @classmethod
    def normalise_recurrence(cls, value: str) -> str:
        value = (value or "").strip().lower()
        return value if value in ("daily", "weekly", "monthly") else ""


class UpdateMeetingRequest(BaseModel):
    title: Annotated[str | None, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] = None
    description: str | None = Field(default=None, max_length=2000)
    start_time: datetime | None = None
    duration_minutes: int | None = Field(default=None, ge=5, le=1440)
    passcode_enabled: bool | None = None
    passcode: str | None = Field(default=None, max_length=16)
    waiting_room: bool | None = None
    host_video_on: bool | None = None
    participant_video_on: bool | None = None
    chat_enabled: bool | None = None
    join_anytime: bool | None = None
    mute_on_entry: bool | None = None
    auto_record: bool | None = None
    invitees: str | None = Field(default=None, max_length=2000)

    @field_validator("invitees")
    @classmethod
    def normalise_invitees(cls, value: str | None) -> str | None:
        return _normalise_invitees(value) if isinstance(value, str) else value

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str | None) -> str | None:
        return _clean_single_line(value) if isinstance(value, str) else value

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str | None) -> str | None:
        return _clean_multiline(value) if isinstance(value, str) else value

    @field_validator("passcode")
    @classmethod
    def validate_passcode(cls, value: str | None) -> str | None:
        return _validate_passcode(value) if isinstance(value, str) else value


class JoinMeetingRequest(BaseModel):
    display_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    passcode: str = Field(default="", max_length=16)

    @field_validator("display_name")
    @classmethod
    def clean_display_name(cls, value: str) -> str:
        cleaned = _clean_single_line(value)
        if not cleaned:
            raise ValueError("Enter your name")
        return cleaned
    # The "pwd" token from an invite link (Zoom's /j/<id>?pwd=...). It
    # stands in for the passcode so people joining by link are not asked.
    pwd: str = Field(default="", max_length=64)


class MeetingResponse(BaseModel):
    id: int
    meeting_code: str
    formatted_code: str
    title: str
    description: str
    type: str
    status: str
    start_time: datetime
    duration_minutes: int
    host_id: int
    host_name: str
    is_host: bool
    created_at: datetime
    # Security / admission options. The passcode is only returned to the
    # host (they created it); guests learn *that* one is required, not it.
    has_passcode: bool = False
    passcode: str = ""
    # Shown with the passcode (host only): the numeric passcode for
    # phone/room systems and the invite-link token. Participants who
    # could read these could re-enter after removal or share entry
    # the host never approved.
    numeric_passcode: str = ""
    invite_pwd: str = ""
    waiting_room: bool = False
    locked: bool = False
    host_video_on: bool = False
    participant_video_on: bool = False
    chat_enabled: bool = True
    join_anytime: bool = False
    mute_on_entry: bool = False
    auto_record: bool = False
    notes_enabled: bool = True
    ai_summary_enabled: bool = True
    ai_questions_enabled: bool = True
    invitees: list[str] = []
    recurrence_rule: str = ""
    recurrence_parent_id: int | None = None
    # True for the current viewer when they are in this meeting's waiting
    # room (joined but not yet admitted by the host).
    is_waiting: bool = False
    # Lifecycle: when the meeting last went live, whether a scheduled
    # meeting's ID expired (30 days), and whether the host deleted it
    # (participants still see their history row).
    last_started_at: datetime | None = None
    expired: bool = False
    deleted: bool = False
    # Set only when invite-join created a guest session for this browser.
    access_token: str | None = None


class InviteMeetingResponse(BaseModel):
    """Minimal public lookup for the signed-out join page: enough to show
    "title · Hosted by X" and whether a passcode/waiting room applies —
    never the passcode itself, invitee list, or internal ids."""

    meeting_code: str
    formatted_code: str
    title: str
    host_name: str
    status: str
    type: str
    start_time: datetime
    duration_minutes: int
    has_passcode: bool = False
    waiting_room: bool = False


class ParticipantResponse(BaseModel):
    id: int
    display_name: str
    role: str
    joined_at: datetime
    admission: str = "admitted"

    model_config = {"from_attributes": True}


def format_meeting_code(code: str) -> str:
    """11 digits as Zoom shows them: 123 4567 8901."""
    return f"{code[:3]} {code[3:7]} {code[7:]}"


def _bool(value: object) -> bool:
    return bool(value)


def _meeting_digest(meeting: Meeting, purpose: str) -> bytes:
    """Keyed digest of the meeting's passcode, so derived values change
    when the passcode changes and cannot be forged without the server key."""
    key = get_settings().jwt_secret.encode()
    message = f"{purpose}:{meeting.meeting_code}:{meeting.passcode}".encode()
    return hmac.new(key, message, hashlib.sha256).digest()


def invite_pwd(meeting: Meeting) -> str:
    """Token embedded in invite links in place of the passcode."""
    if not meeting.passcode:
        return ""
    return base64.urlsafe_b64encode(_meeting_digest(meeting, "pwd")[:24]).decode().rstrip("=")


def numeric_passcode(meeting: Meeting) -> str:
    """Six-digit passcode for phone / room systems, derived from the passcode."""
    if not meeting.passcode:
        return ""
    return f"{int.from_bytes(_meeting_digest(meeting, 'num')[:4], 'big') % 1_000_000:06d}"


def _meeting_expired(meeting: Meeting) -> bool:
    """Mirror of the service rule: scheduled IDs expire 30 days after
    the scheduled time or last start (live meetings never expire)."""
    if meeting.type != "scheduled" or meeting.status == "live":
        return False
    from datetime import timedelta

    from app.models.user import utcnow

    reference = meeting.last_started_at or meeting.start_time
    return utcnow() > reference + timedelta(days=30)


def meeting_to_response(
    meeting: Meeting,
    current_user: User,
    is_waiting: bool = False,
    reveal_passcode: bool = False,
) -> MeetingResponse:
    is_host = meeting.host_id == current_user.id
    # Only the host ever receives the passcode, numeric passcode or
    # invite token. `reveal_passcode` is kept for call-site clarity
    # but no longer widens this: a participant who learns the
    # passcode can re-enter after removal and invite others.
    reveal = is_host and not is_waiting
    # Host setting: keep the passcode out of invite links entirely.
    embed_passcode = True
    if meeting.host is not None:
        from app.services.settings import get_settings as _host_settings

        embed_passcode = bool(_host_settings(meeting.host)["embed_passcode_in_link"])
    return MeetingResponse(
        id=meeting.id,
        meeting_code=meeting.meeting_code,
        formatted_code=format_meeting_code(meeting.meeting_code),
        title=meeting.title,
        description=meeting.description,
        type=meeting.type,
        status=meeting.status,
        start_time=meeting.start_time,
        duration_minutes=meeting.duration_minutes,
        host_id=meeting.host_id,
        host_name=meeting.host.name if meeting.host else "",
        is_host=is_host,
        created_at=meeting.created_at,
        has_passcode=bool(meeting.passcode),
        passcode=meeting.passcode if reveal else "",
        numeric_passcode=numeric_passcode(meeting) if reveal else "",
        invite_pwd=invite_pwd(meeting) if reveal and embed_passcode else "",
        waiting_room=_bool(meeting.waiting_room_enabled),
        locked=_bool(meeting.locked),
        host_video_on=_bool(meeting.host_video_on),
        participant_video_on=_bool(meeting.participant_video_on),
        chat_enabled=_bool(meeting.chat_enabled),
        join_anytime=_bool(meeting.join_anytime),
        mute_on_entry=_bool(meeting.mute_on_entry),
        auto_record=_bool(meeting.auto_record),
        notes_enabled=_bool(getattr(meeting, "notes_enabled", 1)),
        ai_summary_enabled=_bool(getattr(meeting, "ai_summary_enabled", 1)),
        ai_questions_enabled=_bool(getattr(meeting, "ai_questions_enabled", 1)),
        invitees=(
            [i for i in (meeting.invitees or "").split(",") if i] if is_host else []
        ),
        recurrence_rule=meeting.recurrence_rule or "",
        recurrence_parent_id=meeting.recurrence_parent_id,
        is_waiting=is_waiting,
        last_started_at=meeting.last_started_at,
        expired=_meeting_expired(meeting),
        deleted=meeting.deleted_at is not None,
    )


def invite_to_response(meeting: Meeting) -> InviteMeetingResponse:
    return InviteMeetingResponse(
        meeting_code=meeting.meeting_code,
        formatted_code=format_meeting_code(meeting.meeting_code),
        title=meeting.title,
        host_name=meeting.host.name if meeting.host else "",
        status=meeting.status,
        type=meeting.type,
        start_time=meeting.start_time,
        duration_minutes=meeting.duration_minutes,
        has_passcode=bool(meeting.passcode),
        waiting_room=_bool(meeting.waiting_room_enabled),
    )


def generate_passcode() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"
    return "".join(secrets.choice(alphabet) for _ in range(6))


def recurrence_delta(rule: str, every: int) -> timedelta:
    if rule == "daily":
        return timedelta(days=every)
    if rule == "monthly":
        return timedelta(days=30 * every)
    return timedelta(days=7 * every)  # weekly (default)


class MeetingNoteRequest(BaseModel):
    content: str = Field(default="", max_length=50_000)
    transcript: str = Field(default="", max_length=200_000)


class MeetingNoteResponse(BaseModel):
    meeting_code: str
    title: str
    content: str
    transcript: str
    updated_at: datetime | None = None


class SfuMuteRequest(BaseModel):
    # Peers are addressed by their WebSocket peer id: account ids are
    # never disclosed to other participants.
    peer_id: str
    muted: bool = True


class SfuRemoveRequest(BaseModel):
    peer_id: str


class MeetingFeedbackRequest(BaseModel):
    rating: Literal["good", "bad"]
    comment: str = Field(default="", max_length=1000)
