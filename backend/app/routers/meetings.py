from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.db.database import get_db
from app.models.user import User
from app.schemas.meeting import (
    InstantMeetingRequest,
    JoinMeetingRequest,
    MeetingResponse,
    ParticipantResponse,
    ScheduleMeetingRequest,
    meeting_to_response,
)
from app.services import meetings as meeting_service

router = APIRouter(prefix="/api/meetings", tags=["meetings"])


@router.post("/instant", response_model=MeetingResponse, status_code=status.HTTP_201_CREATED)
def create_instant(
    payload: InstantMeetingRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.create_instant_meeting(db, current_user, payload.title)
    return meeting_to_response(meeting, current_user)


@router.post("/schedule", response_model=MeetingResponse, status_code=status.HTTP_201_CREATED)
def schedule(
    payload: ScheduleMeetingRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.schedule_meeting(db, current_user, payload)
    return meeting_to_response(meeting, current_user)


@router.get("/upcoming", response_model=list[MeetingResponse])
def upcoming(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return [meeting_to_response(m, current_user) for m in meeting_service.list_upcoming(db, current_user)]


@router.get("/recent", response_model=list[MeetingResponse])
def recent(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return [meeting_to_response(m, current_user) for m in meeting_service.list_recent(db, current_user)]


@router.get("/{code}", response_model=MeetingResponse)
def get_meeting(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.get_meeting_by_code(db, code)
    return meeting_to_response(meeting, current_user)


@router.post("/{code}/join", response_model=MeetingResponse)
def join(
    code: str,
    payload: JoinMeetingRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.join_meeting(db, current_user, code, payload.display_name)
    return meeting_to_response(meeting, current_user)


@router.post("/{code}/leave", response_model=MeetingResponse)
def leave(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.leave_meeting(db, current_user, code)
    return meeting_to_response(meeting, current_user)


@router.get("/{code}/participants", response_model=list[ParticipantResponse])
def participants(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return meeting_service.list_active_participants(db, code)
