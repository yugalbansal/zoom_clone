from datetime import datetime

from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.models.meeting import Meeting
from app.models.user import User


class InstantMeetingRequest(BaseModel):
    title: str | None = Field(default=None, max_length=200)


class ScheduleMeetingRequest(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    description: str = Field(default="", max_length=2000)
    start_time: datetime
    duration_minutes: int = Field(default=30, ge=5, le=1440)


class JoinMeetingRequest(BaseModel):
    display_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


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


class ParticipantResponse(BaseModel):
    id: int
    display_name: str
    role: str
    joined_at: datetime

    model_config = {"from_attributes": True}


def format_meeting_code(code: str) -> str:
    """11 digits as Zoom shows them: 123 4567 8901."""
    return f"{code[:3]} {code[3:7]} {code[7:]}"


def meeting_to_response(meeting: Meeting, current_user: User) -> MeetingResponse:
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
        is_host=meeting.host_id == current_user.id,
        created_at=meeting.created_at,
    )
