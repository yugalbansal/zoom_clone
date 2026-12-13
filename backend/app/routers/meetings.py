from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.ratelimit import check_rate_limit
from app.core.security import (
    get_account_user,
    get_current_user,
    issue_token,
    request_tokens,
    set_auth_cookie,
    user_from_token,
)
from app.db.database import get_db
import json

from app.core.config import get_settings
from app.models.meeting import Meeting
from app.models.participant import Participant
from app.models.user import User
from app.schemas.meeting import (
    InstantMeetingRequest,
    InviteMeetingResponse,
    JoinMeetingRequest,
    MeetingFeedbackRequest,
    MeetingNoteRequest,
    MeetingNoteResponse,
    MeetingResponse,
    ParticipantResponse,
    ScheduleMeetingRequest,
    SfuMuteRequest,
    SfuRemoveRequest,
    UpdateMeetingRequest,
    format_meeting_code,
    invite_pwd,
    invite_to_response,
    meeting_to_response,
    numeric_passcode,
)
from app.services import livekit as livekit_service
from app.services import meetings as meeting_service
from app.services import signaling
from app.services.auth import is_demo_email

router = APIRouter(prefix="/api/meetings", tags=["meetings"])


@router.post("/instant", response_model=MeetingResponse, status_code=status.HTTP_201_CREATED)
def create_instant(
    payload: InstantMeetingRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    check_rate_limit(request, "meeting_create", current_user.email)
    meeting = meeting_service.create_instant_meeting(db, current_user, payload.title)
    return meeting_to_response(meeting, current_user)


@router.post("/schedule", response_model=MeetingResponse, status_code=status.HTTP_201_CREATED)
def schedule(
    payload: ScheduleMeetingRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    check_rate_limit(request, "meeting_create", current_user.email)
    meeting = meeting_service.schedule_meeting(db, current_user, payload)
    return meeting_to_response(meeting, current_user)


@router.get("/upcoming", response_model=list[MeetingResponse])
def upcoming(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return [meeting_to_response(m, current_user) for m in meeting_service.list_upcoming(db, current_user)]


@router.get("/recent", response_model=list[MeetingResponse])
def recent(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return [meeting_to_response(m, current_user) for m in meeting_service.list_recent(db, current_user)]


def _note_response(meeting, note) -> MeetingNoteResponse:
    return MeetingNoteResponse(
        meeting_code=meeting.meeting_code,
        title=meeting.title,
        content=note.content if note else "",
        transcript=note.transcript if note else "",
        updated_at=note.updated_at if note else None,
    )


@router.get("/notes", response_model=list[MeetingNoteResponse])
def my_notes(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Every meeting note the current user saved, newest first."""
    return [_note_response(meeting, note) for meeting, note in meeting_service.list_notes(db, current_user)]


@router.get("/whiteboards")
def list_whiteboards(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Meetings with a saved whiteboard that this user may view."""
    from app.models.whiteboard import MeetingWhiteboard

    boards = db.scalars(
        select(MeetingWhiteboard).order_by(MeetingWhiteboard.updated_at.desc())
    )
    results = []
    seen: set[int] = set()
    for board in boards:
        if board.meeting_id in seen:
            continue
        seen.add(board.meeting_id)
        meeting = db.get(Meeting, board.meeting_id)
        if meeting is None:
            continue
        if meeting.host_id != current_user.id and not meeting_service.has_participated(
            db, meeting, current_user
        ):
            continue
        stroke_count = 0
        for row in db.scalars(
            select(MeetingWhiteboard).where(MeetingWhiteboard.meeting_id == meeting.id)
        ):
            try:
                stroke_count += len(json.loads(row.strokes_json or "[]"))
            except (TypeError, ValueError):
                pass
        if stroke_count == 0:
            continue
        results.append(
            {
                "meeting_code": meeting.meeting_code,
                "formatted_code": format_meeting_code(meeting.meeting_code),
                "title": meeting.title,
                "status": meeting.status,
                "start_time": meeting.start_time.isoformat(),
                "stroke_count": stroke_count,
                "updated_at": board.updated_at.isoformat(),
            }
        )
    return {"whiteboards": results[:50]}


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
    # A deleted meeting is gone for its host; participants keep their
    # history view (with the deleted flag) below.
    if meeting.deleted_at is not None and meeting.host_id == current_user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Meeting not found")
    # Full details (title, schedule, host) are for the host and people
    # who have joined; the public invite endpoint serves the join page.
    # Without this, guessing an 11-digit code enumerated meeting data.
    if meeting.host_id != current_user.id and not meeting_service.has_participated(
        db, meeting, current_user
    ):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Join the meeting to see its details")
    is_waiting = meeting_service._is_waiting(
        db, meeting.id, current_user.id, meeting.meeting_code
    )
    return meeting_to_response(meeting, current_user, is_waiting=is_waiting)


def _ensure_not_removed(db: Session, meeting, user: User) -> None:
    if meeting_service.is_removed(db, meeting, user):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You have been removed from this meeting by the host"
        )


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
        db, current_user, code, payload.display_name, payload.passcode, payload.pwd
    )
    return meeting_to_response(meeting, current_user, is_waiting=is_waiting)


@router.post("/{code}/invite-join", response_model=MeetingResponse)
def join_from_invite(
    code: str,
    payload: JoinMeetingRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    check_rate_limit(request, "invite_join", code)
    meeting = meeting_service.get_meeting_by_code(db, code)
    if meeting.deleted_at is not None:
        raise HTTPException(status.HTTP_410_GONE, "This meeting was deleted by the host")
    if meeting_service.meeting_expired(meeting):
        raise HTTPException(status.HTTP_410_GONE, "This meeting has expired")
    if meeting.status == "ended" and not (
        meeting_service.meeting_restartable(meeting) and meeting.join_anytime
    ):
        # join_meeting restarts a restartable meeting for join-anytime
        # guests; everyone else gets the ended message before a
        # throwaway guest account is minted.
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "This meeting has ended. Ask the host to start it again."
            if meeting_service.meeting_restartable(meeting)
            else "This meeting has ended",
        )

    user = None
    for token in request_tokens(request):
        user = user_from_token(db, token)
        if user is not None:
            break
    if user is not None:
        _ensure_not_removed(db, meeting, user)
    guest = user is None or is_demo_email(user.email)
    # Check the passcode before creating a throwaway guest account.
    # Only the host, or someone with a live socket already in the
    # room, skips it: a stale participant row must not bypass a
    # rotated passcode (join_meeting re-checks the same way).
    already_in = not guest and (
        meeting.host_id == user.id
        or meeting_service.has_live_peer(meeting.meeting_code, user.id)
        or meeting_service.passcode_already_verified(db, meeting, user)
    )
    if not already_in and not meeting_service.passcode_ok(meeting, payload.passcode, payload.pwd):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Incorrect meeting passcode" if (payload.passcode or payload.pwd) else "This meeting requires a passcode",
        )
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
        db, user, meeting.meeting_code, payload.display_name, payload.passcode, payload.pwd
    )
    result = meeting_to_response(joined, user, is_waiting=is_waiting)
    if guest:
        set_auth_cookie(response, user)
        result.access_token = issue_token(user)
    return result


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
    signaling.registry.forget_meeting(meeting.meeting_code)
    for peer in signaling.registry.peers(meeting.meeting_code):
        await signaling.send(peer, {"type": "meeting-ended", "reason": "host-ended"})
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
    # Who is in a meeting is visible to the people in it, not to anyone
    # who can guess the meeting code.
    meeting = meeting_service.get_meeting_by_code(db, code)
    if meeting.host_id != current_user.id and not meeting_service.is_active_participant(
        db, meeting, current_user
    ):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Join the meeting to see its participants")
    return meeting_service.list_active_participants(db, code)


@router.get("/{code}/whiteboard")
def get_whiteboard(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Read-only strokes for the Whiteboards page (membership-gated)."""
    from app.models.whiteboard import MeetingWhiteboard

    meeting = meeting_service.get_meeting_by_code(db, code)
    meeting_service._ensure_member(db, meeting, current_user)
    boards = []
    for row in db.scalars(
        select(MeetingWhiteboard)
        .where(MeetingWhiteboard.meeting_id == meeting.id)
        .order_by(MeetingWhiteboard.group_no.asc())
    ):
        try:
            strokes = json.loads(row.strokes_json or "[]")
        except (TypeError, ValueError):
            strokes = []
        boards.append({"group": row.group_no, "strokes": strokes})
    return {
        "meeting_code": meeting.meeting_code,
        "title": meeting.title,
        "boards": boards,
    }


@router.get("/{code}/notes", response_model=MeetingNoteResponse)
def get_notes(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting, note = meeting_service.get_note(db, current_user, code)
    return _note_response(meeting, note)


@router.put("/{code}/notes", response_model=MeetingNoteResponse)
def put_notes(
    code: str,
    payload: MeetingNoteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting, note = meeting_service.save_note(
        db, current_user, code, payload.content, payload.transcript
    )
    return _note_response(meeting, note)


@router.get("/{code}/chat-history")
def chat_history(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Saved chat for meetings whose host enabled auto-saving chats.

    Membership-gated like notes. Host-only messages stay visible to
    their sender and the hosts, matching the live audience rule.
    """
    from app.models.meeting_notes import MeetingChatMessage

    meeting = meeting_service.get_meeting_by_code(db, code)
    meeting_service._ensure_member(db, meeting, current_user)
    rows = db.scalars(
        select(MeetingChatMessage)
        .where(MeetingChatMessage.meeting_id == meeting.id)
        .order_by(MeetingChatMessage.sent_at.asc(), MeetingChatMessage.id.asc())
    )
    is_host = meeting.host_id == current_user.id
    return {
        "messages": [
            {
                "id": row.id,
                "display_name": row.display_name,
                "text": row.text,
                "audience": row.audience,
                "sent_at": row.sent_at.isoformat(),
            }
            for row in rows
            if row.audience != "host" or is_host or row.user_id == current_user.id
        ]
    }


# ---- SFU host controls -------------------------------------------------
# In SFU mode, muting and removal must bind at the media layer, not
# just ask the target's client to cooperate. These endpoints apply
# the same authorization as the WebSocket host actions (host or
# co-host; nobody but the owner acts on the owner), enforce through
# the LiveKit RoomService API, and then mirror the WebSocket state
# changes so presence and tiles stay consistent.


def _sfu_host_peer(meeting: Meeting, current_user: User) -> signaling.Peer:
    settings = get_settings()
    if not livekit_service.livekit_configured(settings):
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "SFU is not configured on this server",
        )
    caller = next(
        (
            peer
            for peer in signaling.registry.peers(meeting.meeting_code)
            if peer.user_id == current_user.id and peer.admission == "admitted"
        ),
        None,
    )
    if caller is None or caller.role != "host":
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only the host can do that"
        )
    return caller


def _sfu_target_peer(meeting: Meeting, peer_id: str) -> signaling.Peer:
    target = signaling.registry.get(meeting.meeting_code, peer_id)
    if target is None or target.admission != "admitted":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Participant not found")
    return target


def _sfu_account_peers(meeting: Meeting, user_id: int) -> list[signaling.Peer]:
    return [
        peer
        for peer in signaling.registry.peers(meeting.meeting_code)
        if peer.user_id == user_id and peer.admission == "admitted"
    ]


def _guard_not_owner(caller: signaling.Peer, targets: list[signaling.Peer]) -> None:
    if any(peer.owner for peer in targets) and not caller.owner:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Co-hosts cannot do that to the host"
        )


async def _sfu_mute_peer(
    meeting: Meeting, caller: signaling.Peer, target: signaling.Peer, muted: bool
) -> None:
    settings = get_settings()
    room = livekit_service.room_name(meeting.meeting_code, target.group)
    identity = str(target.user_id)
    participants = livekit_service.list_participants(settings, room)
    participant = next(
        (item for item in participants if item.get("identity") == identity), None
    )
    track_sid = livekit_service.find_mic_track_sid(participant) if participant else None
    if track_sid:
        livekit_service.mute_published_track(settings, room, identity, track_sid, muted)
    target.muted = muted
    if muted:
        await signaling.send(
            target, {"type": "force-mute", "message": f"{caller.display_name} muted you"}
        )
    await signaling.broadcast(
        meeting.meeting_code,
        {
            "type": "media-state",
            "peer_id": target.peer_id,
            "muted": muted,
            "video_off": target.video_off,
        },
        exclude_peer_id=target.peer_id,
        group=target.group,
        include_hosts=True,
    )


@router.post("/{code}/sfu/mute")
async def sfu_mute(
    code: str,
    payload: SfuMuteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.get_meeting_by_code(db, code)
    caller = _sfu_host_peer(meeting, current_user)
    target = _sfu_target_peer(meeting, payload.peer_id)
    targets = _sfu_account_peers(meeting, target.user_id)
    _guard_not_owner(caller, targets)
    try:
        for account_peer in targets:
            await _sfu_mute_peer(meeting, caller, account_peer, payload.muted)
    except livekit_service.LiveKitError as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(error)) from error
    return {"detail": "Participant muted" if payload.muted else "Participant unmuted"}


@router.post("/{code}/sfu/mute-all")
async def sfu_mute_all(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.get_meeting_by_code(db, code)
    caller = _sfu_host_peer(meeting, current_user)
    targets = [
        peer
        for peer in signaling.registry.peers(meeting.meeting_code)
        if peer.peer_id != caller.peer_id and peer.admission == "admitted"
    ]
    if not caller.owner:
        targets = [peer for peer in targets if not peer.owner]
    muted = 0
    errors: list[str] = []
    for target in targets:
        try:
            await _sfu_mute_peer(meeting, caller, target, True)
            muted += 1
        except livekit_service.LiveKitError as error:
            errors.append(str(error))
    if errors and muted == 0:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, errors[0])
    return {"detail": f"Muted {muted} participant(s)"}


@router.post("/{code}/sfu/remove")
async def sfu_remove(
    code: str,
    payload: SfuRemoveRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meeting = meeting_service.get_meeting_by_code(db, code)
    caller = _sfu_host_peer(meeting, current_user)
    target = _sfu_target_peer(meeting, payload.peer_id)
    if target.user_id == current_user.id:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "You cannot remove yourself"
        )
    targets = _sfu_account_peers(meeting, target.user_id)
    _guard_not_owner(caller, targets)

    # Same removal contract as the WebSocket action: every connection
    # of the account leaves, the removal persists, and the passcode
    # rotates so credentials learned inside stop working.
    room = signaling.registry.room(meeting.meeting_code)
    if room is not None:
        room.cohosts.discard(target.user_id)
        room.user_feedback_state.pop(target.user_id, None)
    signaling.registry.mark_removed(meeting.meeting_code, target.user_id)
    new_passcode = meeting_service.record_removal(db, meeting, target.user_id)
    rotated = {
        "passcode": new_passcode,
        "numeric_passcode": numeric_passcode(meeting),
        "invite_pwd": invite_pwd(meeting),
    }

    settings = get_settings()
    identity = str(target.user_id)
    sfu_rooms = {livekit_service.room_name(meeting.meeting_code, 0)}
    sfu_rooms.update(
        livekit_service.room_name(meeting.meeting_code, target.group)
        for target in targets
    )
    for sfu_room in sfu_rooms:
        try:
            livekit_service.remove_participant(settings, sfu_room, identity)
        except livekit_service.LiveKitError:
            # Not present in that SFU room (or SFU briefly down): the
            # WebSocket removal below still disconnects them, and the
            # token endpoint refuses rejoin.
            pass

    for victim in targets:
        await signaling.send(
            victim,
            {
                "type": "removed",
                "message": f"You were removed from the meeting by {caller.display_name}.",
            },
        )
        signaling.registry.leave(meeting.meeting_code, victim.peer_id)
        await signaling.broadcast(
            meeting.meeting_code,
            {
                "type": "participant-removed",
                "peer_id": victim.peer_id,
                "display_name": victim.display_name,
            },
            group=victim.group,
            include_hosts=True,
        )
        await signaling.broadcast(
            meeting.meeting_code,
            {"type": "peer-left", "peer_id": victim.peer_id},
            group=victim.group,
            include_hosts=True,
        )
        try:
            await victim.websocket.close(code=4410)  # CLOSE_REMOVED
        except Exception:
            pass
    still_present = any(
        peer.user_id == target.user_id
        for peer in signaling.registry.peers(meeting.meeting_code)
    )
    if not still_present:
        participant = db.scalar(
            select(Participant).where(
                Participant.meeting_id == meeting.id,
                Participant.user_id == target.user_id,
                Participant.left_at.is_(None),
            )
        )
        if participant is not None:
            participant.left_at = datetime.now(timezone.utc)
            db.commit()
    for host_peer in signaling.registry.peers(meeting.meeting_code):
        if host_peer.owner:
            await signaling.send(host_peer, {"type": "passcode-rotated", **rotated})
    return {"detail": "Participant removed"}


@router.post("/{code}/feedback", status_code=status.HTTP_201_CREATED)
def feedback(
    code: str,
    payload: MeetingFeedbackRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    check_rate_limit(request, "feedback", f"{code}:{current_user.email}")
    meeting_service.add_feedback(db, current_user, code, payload.rating, payload.comment)
    return {"detail": "Thanks for your feedback"}
