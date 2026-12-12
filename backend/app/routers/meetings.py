from uuid import uuid4

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.core.ratelimit import check_rate_limit
from app.core.security import get_current_user, set_auth_cookie, user_from_token
from app.db.database import get_db
from app.models.user import User
from app.schemas.meeting import (
    InstantMeetingRequest,
    InviteMeetingResponse,
    JoinMeetingRequest,
    MeetingResponse,
    ParticipantResponse,
    ScheduleMeetingRequest,
    UpdateMeetingRequest,
    invite_to_response,
    meeting_to_response,
)
from app.services import meetings as meeting_service
from app.services import signaling
from app.services.auth import DEMO_EMAIL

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


@router.get("/{code}/invite", response_model=InviteMeetingResponse)
def get_invite_meeting(code: str, request: Request, db: Session = Depends(get_db)):
    """Public, minimal lookup for the signed-out join page."""
    check_rate_limit(request, "invite_lookup")
    meeting = meeting_service.get_meeting_by_code(db, code)
    return invite_to_response(meeting)


@router.get("/{code}", response_model=MeetingResponse)
def get_meeting(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.get_meeting_by_code(db, code)
    is_waiting = meeting_service._is_waiting(db, meeting.id, current_user.id)
    return meeting_to_response(meeting, current_user, is_waiting=is_waiting)


@router.patch("/{code}", response_model=MeetingResponse)
def update_meeting(
    code: str,
    payload: UpdateMeetingRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.update_meeting(db, current_user, code, payload)
    return meeting_to_response(meeting, current_user)


@router.delete("/{code}")
def delete_meeting(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting_service.delete_meeting(db, current_user, code)
    return {"detail": "Meeting deleted"}


@router.post("/{code}/join", response_model=MeetingResponse)
def join(
    code: str,
    payload: JoinMeetingRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    check_rate_limit(request, "meeting_join", code)
    meeting, is_waiting = meeting_service.join_meeting(
        db, current_user, code, payload.display_name, payload.passcode
    )
    return meeting_to_response(meeting, current_user, is_waiting=is_waiting)


@router.post("/{code}/invite-join", response_model=MeetingResponse)
def join_from_invite(
    code: str,
    payload: JoinMeetingRequest,
    request: Request,
    response: Response,
    access_token: str | None = Cookie(default=None),
    db: Session = Depends(get_db),
):
    check_rate_limit(request, "invite_join", code)
    meeting = meeting_service.get_meeting_by_code(db, code)
    if meeting.status == "ended":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This meeting has ended")

    user = user_from_token(db, access_token)
    guest = user is None or user.email == DEMO_EMAIL
    if guest:
        # Invite visitors must never inherit the shared demo host's identity.
        user = User(
            name=payload.display_name,
            email=f"{uuid4().hex}@guest.invalid",
            password_hash="!",
        )
        db.add(user)
        db.flush()

    joined, is_waiting = meeting_service.join_meeting(
        db, user, meeting.meeting_code, payload.display_name, payload.passcode
    )
    if guest:
        set_auth_cookie(response, user)
    return meeting_to_response(joined, user, is_waiting=is_waiting)


@router.post("/{code}/leave", response_model=MeetingResponse)
def leave(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.leave_meeting(db, current_user, code)
    return meeting_to_response(meeting, current_user)


@router.post("/{code}/end", response_model=MeetingResponse)
async def end(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.end_meeting(db, current_user, code)
    for peer in signaling.registry.peers(meeting.meeting_code):
        await signaling.send(peer, {"type": "meeting-ended"})
        try:
            await peer.websocket.close(code=4409)
        except Exception:
            pass
    return meeting_to_response(meeting, current_user)


@router.get("/{code}/participants", response_model=list[ParticipantResponse])
def participants(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return meeting_service.list_active_participants(db, code)
