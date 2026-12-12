"""WebSocket endpoint for meeting signaling, presence, chat, host actions.

One socket per browser tab in a meeting. Authentication reuses the REST
session cookie: the browser sends it on the handshake (including
cross-origin, with the production SameSite=None/Secure settings), so no
token ever appears in a URL or in page JavaScript.
"""

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import COOKIE_NAME, token_claims
from app.db.database import SessionLocal
from app.models.meeting import Meeting
from app.models.participant import Participant
from app.models.user import User, utcnow
from app.services import signaling
from app.services.meetings import normalise_meeting_code

router = APIRouter(tags=["signaling"])

# Application close codes (4000-4999) so the client can tell "log in again"
# apart from "that meeting does not exist" and show the right message.
CLOSE_UNAUTHENTICATED = 4401
CLOSE_MEETING_NOT_FOUND = 4404
CLOSE_MEETING_ENDED = 4409
CLOSE_REMOVED = 4410
CLOSE_BAD_ORIGIN = 4403
CLOSE_WAITING = 4411
CLOSE_LOCKED = 4412


def user_from_token_from_cookie(access_token: str | None):
    """Resolve + version-check the handshake cookie (needs a session)."""
    claims = token_claims(access_token)
    if claims is None:
        return None
    with SessionLocal() as db:
        user = db.get(User, claims[0])
        if user is None or claims[1] != (getattr(user, "token_version", 0) or 0):
            return None
        # Detach a plain copy of the fields the handler needs.
        return user


def _display_name(db, meeting: Meeting, user: User, requested: str | None) -> str:
    """Presentation name for this connection.

    Identity and role always come from the cookie and database. The name
    typed on the join screen is only a label, so accepting it from the
    client cannot grant anyone host rights; it is length-capped and falls
    back to the participant record, then the account name.
    """
    if requested and requested.strip():
        return requested.strip()[:120]
    participant = db.scalar(
        select(Participant)
        .where(
            Participant.meeting_id == meeting.id,
            Participant.user_id == user.id,
            Participant.left_at.is_(None),
        )
        .order_by(Participant.joined_at.desc())
    )
    return participant.display_name if participant else user.name


@router.websocket("/api/ws/meetings/{code}")
async def meeting_socket(websocket: WebSocket, code: str) -> None:
    await websocket.accept()

    # Browsers always send Origin on a WebSocket handshake. Rejecting
    # unknown origins stops another site opening a socket with the user's
    # cookie (cross-site WebSocket hijacking); CORS alone does not cover
    # WebSockets. Non-browser clients send no Origin and rely on the cookie.
    origin = websocket.headers.get("origin")
    if origin and origin not in get_settings().cors_origins:
        await websocket.close(code=CLOSE_BAD_ORIGIN)
        return

    user = user_from_token_from_cookie(websocket.cookies.get(COOKIE_NAME))
    if user is None:
        await websocket.close(code=CLOSE_UNAUTHENTICATED)
        return

    with SessionLocal() as db:
        user = db.get(User, user.id)
        if user is None:
            await websocket.close(code=CLOSE_UNAUTHENTICATED)
            return
        try:
            meeting_code = normalise_meeting_code(code)
        except HTTPException:
            await websocket.close(code=CLOSE_MEETING_NOT_FOUND)
            return
        meeting = db.scalar(select(Meeting).where(Meeting.meeting_code == meeting_code))
        if meeting is None:
            await websocket.close(code=CLOSE_MEETING_NOT_FOUND)
            return
        if meeting.status == "ended":
            await websocket.close(code=CLOSE_MEETING_ENDED)
            return
        # Host rights are decided here, from the database, once. Later
        # host-action messages are checked against this role, never against
        # anything the client claims in a message.
        role = "host" if meeting.host_id == user.id else "participant"
        display_name = _display_name(
            db, meeting, user, websocket.query_params.get("display_name")
        )
        meeting_id = meeting.id
        chat_enabled = bool(meeting.chat_enabled)
        waiting_enabled = bool(meeting.waiting_room_enabled)
        mute_on_entry = bool(meeting.mute_on_entry)
        locked = bool(meeting.locked)
        # Waiting-room admission from the participant row written by the
        # REST join. The host is always admitted.
        row = db.scalar(
            select(Participant).where(
                Participant.meeting_id == meeting.id,
                Participant.user_id == user.id,
                Participant.left_at.is_(None),
            )
        )
        # The REST join validates passcodes and schedule policy. Require its
        # active participant record here too, so a direct WebSocket handshake
        # cannot bypass those checks with only a meeting ID and account cookie.
        if row is None:
            await websocket.close(code=CLOSE_BAD_ORIGIN)
            return
        if meeting.type == "scheduled" and meeting.status == "scheduled":
            await websocket.close(code=CLOSE_WAITING)
            return
        if locked and role != "host" and not any(
            p.user_id == user.id for p in signaling.registry.peers(meeting_code)
        ):
            await websocket.close(code=CLOSE_LOCKED)
            return
        admission = "admitted"
        if role != "host":
            if row is not None and row.admission == "waiting":
                admission = "waiting"
            elif waiting_enabled and meeting.status == "live":
                # Socket raced ahead of the REST join, or the host enabled
                # the waiting room mid-meeting for new joiners.
                other_admitted = any(
                    p.admission == "admitted" and p.user_id != user.id
                    for p in signaling.registry.peers(meeting_code)
                )
                if other_admitted:
                    admission = "waiting"
                    if row is None:
                        db.add(
                            Participant(
                                meeting_id=meeting.id,
                                user_id=user.id,
                                display_name=display_name,
                                role="participant",
                                admission="waiting",
                            )
                        )
                        db.commit()
        # Locked room: nobody new joins (reconnects of existing peers pass).
        already_present = any(
            p.user_id == user.id for p in signaling.registry.peers(meeting_code)
        )
        waiting_rows = [
            p.to_public()
            for p in signaling.registry.peers(meeting_code)
            if p.admission == "waiting"
        ] if role == "host" else []

    peer = signaling.Peer(
        peer_id=signaling.new_peer_id(),
        user_id=user.id,
        display_name=display_name,
        role=role,
        websocket=websocket,
        muted=bool(mute_on_entry and role != "host"),
        admission=admission,
    )
    existing = signaling.registry.join(meeting_code, peer)
    admitted_existing = [p for p in existing if p.admission == "admitted"]

    # The newcomer learns who is already here; existing peers learn about
    # the newcomer. Existing peers create the WebRTC offers, which gives a
    # deterministic answer to "who offers?" and avoids offer glare.
    # Waiting peers learn none of this: they get only their own welcome with
    # an empty participant list, and admitted peers never offer to them.
    await signaling.send(
        peer,
        {
            "type": "welcome",
            "peer_id": peer.peer_id,
            "role": peer.role,
            "admission": peer.admission,
            "chat_enabled": chat_enabled,
            "waiting_room": waiting_enabled,
            "locked": locked,
            "participants": [p.to_public() for p in admitted_existing]
            if peer.admission == "admitted"
            else [],
            "waiting": waiting_rows if peer.admission == "admitted" else [],
        },
    )
    if peer.admission == "admitted":
        await signaling.broadcast(
            meeting_code,
            {"type": "peer-joined", "peer": peer.to_public()},
            exclude_peer_id=peer.peer_id,
        )
    elif role == "host":
        pass
    else:
        # Tell the host (only) that someone is waiting.
        for other in signaling.registry.peers(meeting_code):
            if other.role == "host":
                await signaling.send(
                    other,
                    {
                        "type": "peer-waiting",
                        "peer": {**peer.to_public(), "participant_id": row.id if row else None},
                    },
                )

    removed = False
    try:
        while True:
            raw = await websocket.receive_json()
            message = signaling.validate_client_message(raw)
            if message is None:
                await signaling.send(
                    peer, {"type": "error", "message": "Invalid message"}
                )
                continue
            removed = await _handle_message(meeting_code, meeting_id, peer, message)
            if removed:
                break
    except WebSocketDisconnect:
        pass
    finally:
        # Presence cleanup is the same however the socket ended: Leave
        # button, tab close, network drop, or removal by the host. Without
        # this, ghost peers would linger in everyone else's grid.
        left = signaling.registry.leave(meeting_code, peer.peer_id)
        if left is not None:
            await signaling.broadcast(
                meeting_code, {"type": "peer-left", "peer_id": peer.peer_id}
            )
            # Close the REST participant row when this was the user's last
            # connection (tab close without clicking Leave).
            still_present = any(
                p.user_id == peer.user_id
                for p in signaling.registry.peers(meeting_code)
            )
            if not still_present:
                from app.services.meetings import mark_disconnected

                with SessionLocal() as db:
                    mark_disconnected(db, meeting_id, peer.user_id)


async def _handle_message(
    meeting_code: str, meeting_id: int, peer: signaling.Peer, message: dict
) -> bool:
    """Handle one validated client message. Returns True if peer is removed."""
    message_type = message["type"]

    # Waiting peers may not signal, chat, or claim media state. The only
    # useful thing they can do is wait (and leave by closing the tab).
    if peer.admission == "waiting":
        await signaling.send(
            peer, {"type": "error", "message": "You are in the waiting room"}
        )
        return False

    if message_type in signaling.RELAY_TYPES:
        target = signaling.registry.get(meeting_code, message["to"])
        if (
            target is None
            or target.peer_id == peer.peer_id
            or target.admission != "admitted"
        ):
            await signaling.send(peer, {"type": "error", "message": "Peer not found"})
            return False
        relayed = {"type": message_type, "from": peer.peer_id}
        if message_type == "ice-candidate":
            relayed["candidate"] = message["candidate"]
        else:
            relayed["sdp"] = message["sdp"]
        await signaling.send(target, relayed)
        return False

    if message_type == "chat":
        with SessionLocal() as db:
            meeting = db.get(Meeting, meeting_id)
            if meeting is not None and not meeting.chat_enabled:
                await signaling.send(
                    peer, {"type": "error", "message": "Chat is turned off for this meeting"}
                )
                return False
        await signaling.broadcast(
            meeting_code, signaling.chat_message(peer, message["text"])
        )
        return False

    if message_type == "raise-hand":
        peer.hand_raised = message["raised"]
        await signaling.broadcast(
            meeting_code,
            {
                "type": "hand-raised",
                "peer_id": peer.peer_id,
                "raised": peer.hand_raised,
            },
            exclude_peer_id=peer.peer_id,
        )
        return False

    if message_type == "reaction":
        await signaling.broadcast(
            meeting_code,
            {
                "type": "reaction",
                "peer_id": peer.peer_id,
                "display_name": peer.display_name,
                "emoji": message["emoji"],
            },
            exclude_peer_id=peer.peer_id,
        )
        return False

    if message_type == "media-state":
        peer.muted = message["muted"]
        peer.video_off = message["video_off"]
        await signaling.broadcast(
            meeting_code,
            {
                "type": "media-state",
                "peer_id": peer.peer_id,
                "muted": peer.muted,
                "video_off": peer.video_off,
            },
            exclude_peer_id=peer.peer_id,
        )
        return False

    # Everything below is a host control, enforced here on the server.
    if peer.role != "host":
        await signaling.send(
            peer,
            {"type": "error", "message": "Only the host can do that"},
        )
        return False

    if message_type == "mute-all":
        for other in signaling.registry.peers(meeting_code):
            if other.peer_id != peer.peer_id and other.admission == "admitted":
                other.muted = True
        await signaling.broadcast(
            meeting_code,
            {"type": "mute-all", "from_name": peer.display_name},
            exclude_peer_id=peer.peer_id,
        )
        return False

    if message_type == "waiting-room":
        enabled = bool(message["enabled"])
        with SessionLocal() as db:
            meeting = db.get(Meeting, meeting_id)
            if meeting is not None:
                meeting.waiting_room_enabled = 1 if enabled else 0
                db.commit()
        await signaling.broadcast(
            meeting_code,
            {"type": "waiting-room-changed", "enabled": enabled},
            exclude_peer_id=peer.peer_id,
        )
        return False

    if message_type == "lock-meeting":
        enabled = bool(message["enabled"])
        with SessionLocal() as db:
            meeting = db.get(Meeting, meeting_id)
            if meeting is not None:
                meeting.locked = enabled
                db.commit()
        await signaling.broadcast(
            meeting_code,
            {"type": "meeting-locked", "locked": enabled},
            exclude_peer_id=peer.peer_id,
        )
        return False

    if message_type == "chat-permission":
        enabled = bool(message["enabled"])
        with SessionLocal() as db:
            meeting = db.get(Meeting, meeting_id)
            if meeting is not None:
                meeting.chat_enabled = enabled
                db.commit()
        await signaling.broadcast(
            meeting_code,
            {"type": "chat-enabled", "enabled": enabled},
            exclude_peer_id=peer.peer_id,
        )
        return False

    if message_type == "admit-participant":
        target = signaling.registry.get(meeting_code, message["peer_id"])
        if target is None or target.admission != "waiting":
            await signaling.send(peer, {"type": "error", "message": "Peer not found"})
            return False
        target.admission = "admitted"
        with SessionLocal() as db:
            row = db.scalar(
                select(Participant).where(
                    Participant.meeting_id == meeting_id,
                    Participant.user_id == target.user_id,
                    Participant.left_at.is_(None),
                )
            )
            if row is not None:
                row.admission = "admitted"
                db.commit()
        admitted = [p.to_public() for p in signaling.registry.peers(meeting_code) if p.admission == "admitted" and p.peer_id != target.peer_id]
        await signaling.send(
            target,
            {
                "type": "admitted",
                "participants": admitted,
                "peer": target.to_public(),
            },
        )
        await signaling.broadcast(
            meeting_code,
            {"type": "peer-joined", "peer": target.to_public()},
            exclude_peer_id=target.peer_id,
        )
        # Admitted peers offer to the newcomer (existing-peers-offer rule):
        # they learn about them via peer-joined above.
        return False

    if message_type == "remove-participant":
        target = signaling.registry.get(meeting_code, message["peer_id"])
        if target is None or target.peer_id == peer.peer_id:
            await signaling.send(peer, {"type": "error", "message": "Peer not found"})
            return False
        await signaling.send(
            target,
            {
                "type": "removed",
                "message": f"You were removed from the meeting by {peer.display_name}.",
            },
        )
        signaling.registry.leave(meeting_code, target.peer_id)
        _mark_participant_left(meeting_code, meeting_id, target)
        await signaling.broadcast(
            meeting_code,
            {
                "type": "participant-removed",
                "peer_id": target.peer_id,
                "display_name": target.display_name,
            },
        )
        await signaling.broadcast(
            meeting_code, {"type": "peer-left", "peer_id": target.peer_id}
        )
        try:
            await target.websocket.close(code=CLOSE_REMOVED)
        except Exception:
            pass
        return False

    return False


def _mark_participant_left(meeting_code: str, meeting_id: int, target: signaling.Peer) -> None:
    """Record the removal in the participants table where it is unambiguous.

    Participant rows are per account, while peers are per connection. If the
    removed connection shares an account with someone still present (the
    shared demo account), closing the row would wrongly mark them gone too,
    so that case is left to the REST leave flow.
    """
    still_present = any(
        p.user_id == target.user_id
        for p in signaling.registry.peers(meeting_code)
    )
    if still_present:
        return
    with SessionLocal() as db:
        participant = db.scalar(
            select(Participant)
            .where(
                Participant.meeting_id == meeting_id,
                Participant.user_id == target.user_id,
                Participant.left_at.is_(None),
            )
            .order_by(Participant.joined_at.desc())
        )
        if participant is not None:
            participant.left_at = utcnow()
            db.commit()

