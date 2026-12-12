"""WebSocket endpoint for meeting signaling, presence, chat, host actions.

One socket per browser tab in a meeting. Authentication uses a
60-second ticket minted over REST (browsers cannot set headers on a
WebSocket, and many block cross-site cookies), or the session cookie
when the browser sends it. The long-lived session token is never
accepted in the URL, where it would land in proxy and access logs.
"""

import asyncio
import json

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import COOKIE_NAME, token_claims, ws_ticket_claims
from app.db.database import SessionLocal
from app.models.meeting import Meeting
from app.models.participant import Participant
from app.models.user import User, utcnow
from app.schemas.meeting import invite_pwd, numeric_passcode
from app.services import signaling
from app.services.meetings import is_removed as meeting_is_removed
from app.services.meetings import normalise_meeting_code, record_removal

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
CLOSE_TOO_MANY_CONNECTIONS = 4413

# How long the room survives the owner disconnecting (a refresh
# reconnects well inside this) before the meeting ends itself.
HOST_DISCONNECT_GRACE_SECONDS = 15

# Pending auto-end timers by meeting code, so a host reconnecting
# inside the grace period cancels the end instead of racing it.
_pending_auto_end: dict[str, asyncio.Task] = {}


def _cancel_auto_end(meeting_code: str) -> None:
    task = _pending_auto_end.pop(meeting_code, None)
    if task is not None and not task.done():
        task.cancel()


def _schedule_auto_end(meeting_code: str, meeting_id: int) -> None:
    _cancel_auto_end(meeting_code)
    _pending_auto_end[meeting_code] = asyncio.create_task(
        _auto_end_meeting(meeting_code, meeting_id)
    )


def user_from_token_from_cookie(access_token: str | None):
    """Resolve + version-check the handshake credential (needs a session).

    Accepts a 60-second WS ticket or the session cookie. The session
    token itself is not accepted from the query string.
    """
    claims = ws_ticket_claims(access_token) or token_claims(access_token)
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

    Identity and role always come from the cookie and database. The
    participant record written by the REST join carries the name from
    the join screen, so it wins over the query parameter: otherwise a
    crafted socket could rename itself past the host's rename lock or
    present as someone else. The parameter is only a fallback.
    """
    participant = db.scalar(
        select(Participant)
        .where(
            Participant.meeting_id == meeting.id,
            Participant.user_id == user.id,
            Participant.left_at.is_(None),
        )
        .order_by(Participant.joined_at.desc())
    )
    if participant:
        return participant.display_name
    if requested and requested.strip():
        return requested.strip()[:120]
    return user.name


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

    user = user_from_token_from_cookie(
        websocket.query_params.get("ticket")
        or websocket.cookies.get(COOKIE_NAME)
    )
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
        is_owner = meeting.host_id == user.id
        live_room = signaling.registry.room(meeting_code)
        is_cohost = bool(live_room and user.id in live_room.cohosts)
        role = "host" if is_owner or is_cohost else "participant"
        display_name = _display_name(
            db, meeting, user, websocket.query_params.get("display_name")
        )
        meeting_id = meeting.id
        # Live room settings win over the stored ones: a co-host's
        # session toggles must govern new joiners too.
        chat_enabled = (
            live_room.chat_enabled
            if live_room is not None and live_room.chat_enabled is not None
            else bool(meeting.chat_enabled)
        )
        room_feature_defaults = {
            "notes": bool(meeting.notes_enabled),
            "ai_summary": bool(meeting.ai_summary_enabled),
            "ai_questions": bool(meeting.ai_questions_enabled),
        }
        waiting_enabled = (
            live_room.waiting_room_enabled
            if live_room is not None and live_room.waiting_room_enabled is not None
            else bool(meeting.waiting_room_enabled)
        )
        mute_on_entry = bool(meeting.mute_on_entry)
        locked = (
            live_room.locked
            if live_room is not None and live_room.locked is not None
            else bool(meeting.locked)
        )
        host_video_on = bool(meeting.host_video_on)
        participant_video_on = bool(meeting.participant_video_on)
        # Waiting-room admission from the participant row written by the
        # REST join. The host is always admitted.
        row = db.scalar(
            select(Participant).where(
                Participant.meeting_id == meeting.id,
                Participant.user_id == user.id,
                Participant.left_at.is_(None),
            )
        )
        # Removal is checked first: a removed user's participant row is
        # closed, so the generic "no REST join" refusal below would
        # otherwise mask the removal (and its distinct close code).
        if not is_owner and meeting_is_removed(db, meeting, user):
            await websocket.close(code=CLOSE_REMOVED)
            return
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
                    else:
                        # Keep the DB row in step with the socket: REST
                        # reads admission from the row, so a stale
                        # "admitted" would expose meeting details to
                        # someone the host is holding in the waiting room.
                        row.admission = "waiting"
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

    # Cap simultaneous connections per account: every extra tab is
    # another broadcast target and another tile in everyone's grid.
    same_user_peers = [
        p for p in signaling.registry.peers(meeting_code) if p.user_id == user.id
    ]
    if len(same_user_peers) >= signaling.MAX_PEERS_PER_USER:
        await websocket.close(code=CLOSE_TOO_MANY_CONNECTIONS)
        return

    peer = signaling.Peer(
        peer_id=signaling.new_peer_id(),
        user_id=user.id,
        display_name=display_name,
        role=role,
        websocket=websocket,
        muted=bool(mute_on_entry and role != "host"),
        video_off=not (host_video_on if role == "host" else participant_video_on),
        admission=admission,
        owner=is_owner,
    )
    existing = signaling.registry.join(meeting_code, peer)
    if peer.role == "host" and peer.admission == "admitted":
        _cancel_auto_end(meeting_code)
    if not existing:
        # First connection creates the room: apply the feature defaults
        # the host chose when scheduling (notes / AI summary / questions).
        room = signaling.registry.room(meeting_code)
        if room is not None:
            room.permissions.update(room_feature_defaults)
            room.waiting_room_enabled = waiting_enabled
            room.locked = locked
            room.chat_enabled = chat_enabled
    admitted_existing = [
        p
        for p in existing
        if p.admission == "admitted"
        and (peer.role == "host" or p.group == peer.group or p.role == "host")
    ]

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
            "owner": peer.owner,
            "admission": peer.admission,
            "chat_enabled": chat_enabled,
            "waiting_room": waiting_enabled,
            "locked": locked,
            "participants": [p.to_public() for p in admitted_existing]
            if peer.admission == "admitted"
            else [],
            "waiting": waiting_rows if peer.admission == "admitted" else [],
            **_room_state(meeting_code, peer),
        },
    )
    if peer.admission == "admitted":
        await signaling.broadcast(
            meeting_code,
            {"type": "peer-joined", "peer": peer.to_public()},
            exclude_peer_id=peer.peer_id,
            group=peer.group,
            include_hosts=True,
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
    malformed = 0
    try:
        while True:
            raw_text = await websocket.receive_text()
            if len(raw_text) > signaling.MAX_FRAME_BYTES:
                await signaling.send(
                    peer, {"type": "error", "message": "Message too large"}
                )
                continue
            try:
                raw = json.loads(raw_text)
            except (ValueError, RecursionError):
                # A malformed frame earns an error reply, not a dead
                # handler; repeated garbage closes the socket.
                malformed += 1
                await signaling.send(
                    peer, {"type": "error", "message": "Invalid message"}
                )
                if malformed >= 5:
                    break
                continue
            message = signaling.validate_client_message(raw)
            if message is None:
                await signaling.send(
                    peer, {"type": "error", "message": "Invalid message"}
                )
                continue
            if signaling.rate_limited(peer, message["type"]):
                await signaling.send(
                    peer, {"type": "error", "message": "Too many messages; slow down"}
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
        room_before_leave = signaling.registry.room(meeting_code)
        closed_whiteboard = bool(
            room_before_leave and room_before_leave.whiteboard_open_by == peer.peer_id
        )
        if closed_whiteboard and room_before_leave is not None:
            room_before_leave.whiteboard_open_by = None
        left = signaling.registry.leave(meeting_code, peer.peer_id)
        if closed_whiteboard:
            await signaling.broadcast(
                meeting_code,
                {"type": "whiteboard-share", "enabled": False, "peer_id": peer.peer_id, "display_name": peer.display_name},
                group=peer.group,
                include_hosts=True,
            )
        if left is not None:
            await signaling.broadcast(
                meeting_code,
                {"type": "peer-left", "peer_id": peer.peer_id},
                group=peer.group,
                include_hosts=True,
            )
            # The owner left and no host remains: end the meeting after
            # a grace period (a refresh reconnects inside it) instead
            # of leaving a host-less meeting live forever.
            if left.owner and not any(
                p.role == "host" for p in signaling.registry.peers(meeting_code)
            ):
                _schedule_auto_end(meeting_code, meeting_id)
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


async def _auto_end_meeting(meeting_code: str, meeting_id: int) -> None:
    """End a meeting whose owner disconnected and never came back."""
    try:
        await asyncio.sleep(HOST_DISCONNECT_GRACE_SECONDS)
    except asyncio.CancelledError:
        return
    finally:
        _pending_auto_end.pop(meeting_code, None)
    if any(p.role == "host" for p in signaling.registry.peers(meeting_code)):
        return
    with SessionLocal() as db:
        meeting = db.get(Meeting, meeting_id)
        # The id and code must still agree: never end a different
        # meeting than the one whose owner disconnected.
        if meeting is None or meeting.meeting_code != meeting_code or meeting.status == "ended":
            return
        meeting.status = "ended"
        for participant in db.scalars(
            select(Participant).where(
                Participant.meeting_id == meeting_id,
                Participant.left_at.is_(None),
            )
        ):
            participant.left_at = utcnow()
        db.commit()
    for peer in signaling.registry.peers(meeting_code):
        await signaling.send(peer, {"type": "meeting-ended"})
        try:
            await peer.websocket.close(code=CLOSE_MEETING_ENDED)
        except Exception:
            pass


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
            # Media only flows inside one session/breakout room. Enforce
            # it here, not just in the client, so a crafted client cannot
            # signal across breakout rooms.
            or target.group != peer.group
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
        room = signaling.registry.room(meeting_code)
        if room is not None and room.chat_enabled is not None:
            chat_allowed = room.chat_enabled
        else:
            with SessionLocal() as db:
                meeting = db.get(Meeting, meeting_id)
                chat_allowed = bool(meeting.chat_enabled) if meeting is not None else True
        if not chat_allowed:
            await signaling.send(
                peer, {"type": "error", "message": "Chat is turned off for this meeting"}
            )
            return False
        await signaling.broadcast(
            meeting_code,
            signaling.chat_message(peer, message["text"]),
            group=peer.group,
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
            group=peer.group,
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
            group=peer.group,
        )
        return False

    if message_type == "media-state":
        permissions = _permissions(meeting_code)
        if peer.role != "host":
            if peer.muted and not message["muted"] and not permissions["unmute_self"]:
                await signaling.send(peer, {"type": "force-mute", "message": "The host has disabled unmuting"})
                return False
            if peer.video_off and not message["video_off"] and not permissions["start_video"]:
                await signaling.send(peer, {"type": "force-video-off", "message": "The host has disabled starting video"})
                return False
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
            group=peer.group,
            include_hosts=True,
        )
        return False

    if message_type == "caption":
        if peer.role != "host" and not _permissions(meeting_code)["captions"]:
            await signaling.send(peer, {"type": "error", "message": "The host has turned off captions"})
            return False
        await signaling.broadcast(
            meeting_code,
            {
                "type": "caption",
                "peer_id": peer.peer_id,
                "display_name": peer.display_name,
                "text": message["text"].strip(),
                "final": bool(message.get("final", False)),
            },
            exclude_peer_id=peer.peer_id,
            group=peer.group,
        )
        return False

    if message_type in ("whiteboard-stroke", "whiteboard-clear"):
        room = signaling.registry.room(meeting_code)
        if room is None:
            return False
        # Opening the board is sharing; drawing is its own permission.
        # The opener must not gain draw/clear rights the host withheld.
        can_draw = peer.role == "host" or room.permissions["whiteboard"]
        if not can_draw:
            await signaling.send(peer, {"type": "error", "message": "Only the host can draw on this whiteboard"})
            return False
        if message_type == "whiteboard-clear" and peer.role != "host" and room.whiteboard_open_by != peer.peer_id:
            await signaling.send(peer, {"type": "error", "message": "Only the host can clear the whiteboard"})
            return False
        if message_type == "whiteboard-clear":
            # Clear only this session's strokes; another breakout room's
            # board is not this peer's to erase.
            room.whiteboard = [s for s in room.whiteboard if s.get("group", 0) != peer.group]
            await signaling.broadcast(
                meeting_code,
                {"type": "whiteboard-clear", "by": peer.display_name},
                group=peer.group,
            )
            return False
        stroke = {
            "color": message["stroke"]["color"],
            "width": message["stroke"]["width"],
            "points": message["stroke"]["points"],
            "erase": bool(message["stroke"].get("erase", False)),
            # Server-side tag so strokes stay inside their breakout room,
            # including for late joiners who receive the stored board.
            "group": peer.group,
        }
        room.whiteboard.append(stroke)
        # Keep memory bounded: the oldest strokes go first.
        del room.whiteboard[: max(0, len(room.whiteboard) - signaling.MAX_WHITEBOARD_STROKES)]
        await signaling.broadcast(
            meeting_code,
            {"type": "whiteboard-stroke", "stroke": stroke},
            exclude_peer_id=peer.peer_id,
            group=peer.group,
        )
        return False

    if message_type == "whiteboard-share":
        room = signaling.registry.room(meeting_code)
        if room is None:
            return False
        enabled = bool(message["enabled"])
        if enabled:
            if peer.role != "host" and not room.permissions["share_screen"]:
                await signaling.send(peer, {"type": "error", "message": "The host has disabled sharing"})
                return False
            room.whiteboard_open_by = peer.peer_id
        else:
            if room.whiteboard_open_by is None:
                return False
            if peer.role != "host" and room.whiteboard_open_by != peer.peer_id:
                await signaling.send(peer, {"type": "error", "message": "Only the person sharing the whiteboard can close it"})
                return False
            room.whiteboard_open_by = None
        # Everyone in this session, the sharer included, opens or
        # closes the board together.
        await signaling.broadcast(
            meeting_code,
            {"type": "whiteboard-share", "enabled": enabled, "peer_id": peer.peer_id, "display_name": peer.display_name},
            group=peer.group,
            include_hosts=True,
        )
        return False

    if message_type == "rename":
        target_id = message.get("peer_id") or peer.peer_id
        target = signaling.registry.get(meeting_code, target_id)
        if target is None:
            await signaling.send(peer, {"type": "error", "message": "Peer not found"})
            return False
        if target.peer_id != peer.peer_id and peer.role != "host":
            await signaling.send(peer, {"type": "error", "message": "Only the host can do that"})
            return False
        # Same owner protection as mute/remove/co-host changes: a co-host
        # may rename participants, never the meeting owner or a host.
        if target.role == "host" and not peer.owner and target.peer_id != peer.peer_id:
            await signaling.send(peer, {"type": "error", "message": "Co-hosts cannot do that to the host"})
            return False
        if target.peer_id == peer.peer_id and peer.role != "host" and not _permissions(meeting_code)["rename_self"]:
            await signaling.send(peer, {"type": "error", "message": "The host has disabled renaming"})
            return False
        target.display_name = message["name"].strip()
        _store_display_name(meeting_id, target)
        await signaling.broadcast(
            meeting_code,
            {"type": "peer-renamed", "peer_id": target.peer_id, "display_name": target.display_name},
            group=target.group,
            include_hosts=True,
        )
        return False

    if message_type == "share-state":
        enabled = bool(message["enabled"])
        permissions = _permissions(meeting_code)
        if enabled:
            if peer.role != "host" and not permissions["share_screen"]:
                await signaling.send(peer, {"type": "share-denied", "message": "The host has disabled screen sharing"})
                return False
            others = [
                p for p in signaling.registry.peers(meeting_code)
                if p.sharing and p.peer_id != peer.peer_id and p.group == peer.group
            ]
            if others and not permissions["share_multiple"]:
                if peer.role != "host":
                    await signaling.send(
                        peer,
                        {"type": "share-denied", "message": f"You cannot share while {others[0].display_name} is sharing"},
                    )
                    return False
                # The host overrides the current sharer.
                for other in others:
                    other.sharing = False
                    await signaling.send(other, {"type": "stop-share", "message": f"{peer.display_name} started sharing"})
                    await signaling.broadcast(
                        meeting_code,
                        {"type": "share-state", "peer_id": other.peer_id, "enabled": False},
                        group=other.group,
                        include_hosts=True,
                    )
        peer.sharing = enabled
        await signaling.broadcast(
            meeting_code,
            {"type": "share-state", "peer_id": peer.peer_id, "enabled": enabled},
            group=peer.group,
            include_hosts=True,
        )
        return False

    if message_type == "breakout-join":
        room = signaling.registry.room(meeting_code)
        group = message["group"]
        if room is None or group > len(room.breakouts):
            await signaling.send(peer, {"type": "error", "message": "That breakout room is closed"})
            return False
        # Participants may only return to the main session themselves; the
        # host may visit any open room.
        if peer.role != "host" and group != 0:
            await signaling.send(peer, {"type": "error", "message": "Only the host can do that"})
            return False
        peer.group = group
        await _broadcast_breakouts(meeting_code)
        return False

    # Everything below is a host control, enforced here on the server.
    if peer.role != "host":
        await signaling.send(
            peer,
            {"type": "error", "message": "Only the host can do that"},
        )
        return False

    # Only the meeting's owner may hand out or take back co-host rights,
    # and nobody but the owner may act on the owner.
    if message_type in ("make-host", "revoke-host") and not peer.owner:
        await signaling.send(peer, {"type": "error", "message": "Only the host can change co-hosts"})
        return False
    if message_type in ("mute-participant", "remove-participant", "ask-start-video", "revoke-host"):
        maybe_host = signaling.registry.get(meeting_code, message["peer_id"])
        if maybe_host is not None and maybe_host.role == "host" and not peer.owner:
            await signaling.send(peer, {"type": "error", "message": "Co-hosts cannot do that to the host"})
            return False

    if message_type == "mute-participant":
        target = _target(meeting_code, message["peer_id"], peer)
        if target is None:
            await signaling.send(peer, {"type": "error", "message": "Peer not found"})
            return False
        target.muted = True
        await signaling.send(
            target, {"type": "force-mute", "message": f"{peer.display_name} muted you"}
        )
        await signaling.broadcast(
            meeting_code,
            {"type": "media-state", "peer_id": target.peer_id, "muted": True, "video_off": target.video_off},
            exclude_peer_id=target.peer_id,
            group=target.group,
            include_hosts=True,
        )
        return False

    if message_type == "ask-start-video":
        target = _target(meeting_code, message["peer_id"], peer)
        if target is None:
            await signaling.send(peer, {"type": "error", "message": "Peer not found"})
            return False
        await signaling.send(target, {"type": "ask-start-video", "from_name": peer.display_name})
        return False

    if message_type == "revoke-host":
        target = _target(meeting_code, message["peer_id"], peer)
        if target is None or target.owner or target.role != "host":
            await signaling.send(peer, {"type": "error", "message": "Peer not found"})
            return False
        room = signaling.registry.room(meeting_code)
        if room is not None:
            room.cohosts.discard(target.user_id)
        # Demote every connection of that account: a second tab must
        # not keep host powers after revocation.
        for same_user in signaling.registry.peers(meeting_code):
            if same_user.user_id != target.user_id or same_user.owner:
                continue
            same_user.role = "participant"
            await signaling.send(
                same_user, {"type": "error", "message": f"{peer.display_name} withdrew your co-host permission"}
            )
            await signaling.broadcast(
                meeting_code,
                {"type": "role-changed", "peer_id": same_user.peer_id, "role": "participant"},
                group=same_user.group,
                include_hosts=True,
            )
        return False

    if message_type == "make-host":
        target = _target(meeting_code, message["peer_id"], peer)
        if target is None:
            await signaling.send(peer, {"type": "error", "message": "Peer not found"})
            return False
        room = signaling.registry.room(meeting_code)
        if room is not None:
            room.cohosts.add(target.user_id)
        # Co-host for this live session: host controls in the room. The
        # scheduled meeting itself (edit, end for all) stays with its owner.
        # Every connection of the account gets the role, consistently.
        waiting_list = [
            p.to_public()
            for p in signaling.registry.peers(meeting_code)
            if p.admission == "waiting"
        ]
        for same_user in signaling.registry.peers(meeting_code):
            if same_user.user_id != target.user_id:
                continue
            same_user.role = "host"
            await signaling.broadcast(
                meeting_code,
                {"type": "role-changed", "peer_id": same_user.peer_id, "role": "host"},
                group=same_user.group,
                include_hosts=True,
            )
            # A new co-host manages the waiting room too, so it needs the list.
            await signaling.send(
                same_user, {"type": "waiting-list", "waiting": waiting_list}
            )
        return False

    if message_type == "permissions":
        room = signaling.registry.room(meeting_code)
        if room is None:
            return False
        room.permissions.update(message["permissions"])
        await signaling.broadcast(
            meeting_code, {"type": "permissions", "permissions": room.permissions}
        )
        return False

    if message_type == "breakout-open":
        room = signaling.registry.room(meeting_code)
        if room is None:
            return False
        room.breakouts = [name.strip() for name in message["rooms"]]
        assignments: dict = message["assignments"]
        for other in signaling.registry.peers(meeting_code):
            if other.admission != "admitted":
                continue
            # A co-host cannot move the owner into a breakout room.
            if other.owner and not peer.owner:
                other.group = 0
            else:
                other.group = int(assignments.get(other.peer_id, 0))
        await _broadcast_breakouts(meeting_code)
        return False

    if message_type == "breakout-close":
        room = signaling.registry.room(meeting_code)
        if room is None:
            return False
        room.breakouts = []
        for other in signaling.registry.peers(meeting_code):
            other.group = 0
        await _broadcast_breakouts(meeting_code)
        return False

    if message_type == "breakout-broadcast":
        await signaling.broadcast(
            meeting_code,
            {"type": "breakout-message", "from_name": peer.display_name, "text": message["text"].strip()},
            exclude_peer_id=peer.peer_id,
        )
        return False

    if message_type == "mute-all":
        # Mute per target so the owner (whom a co-host may not mute)
        # never even receives the instruction their client would obey.
        for other in signaling.registry.peers(meeting_code):
            if other.peer_id == peer.peer_id or other.admission != "admitted":
                continue
            if other.owner and not peer.owner:
                continue
            other.muted = True
            await signaling.send(
                other, {"type": "mute-all", "from_name": peer.display_name}
            )
        return False

    if message_type == "waiting-room":
        enabled = bool(message["enabled"])
        room = signaling.registry.room(meeting_code)
        if room is not None:
            room.waiting_room_enabled = enabled
        # Only the owner persists this to the scheduled meeting; a
        # co-host's toggle governs this live session only.
        if peer.owner:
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
        if not enabled:
            # Turning the waiting room off lets everyone already waiting
            # straight in; leaving them parked until individually
            # admitted reads as a hang, not a setting change.
            for waiting_peer in list(signaling.registry.peers(meeting_code)):
                if waiting_peer.admission == "waiting":
                    await _admit_peer(meeting_code, meeting_id, waiting_peer)
        return False

    if message_type == "lock-meeting":
        enabled = bool(message["enabled"])
        room = signaling.registry.room(meeting_code)
        if room is not None:
            room.locked = enabled
        if peer.owner:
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
        room = signaling.registry.room(meeting_code)
        if room is not None:
            room.chat_enabled = enabled
        if peer.owner:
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
        await _admit_peer(meeting_code, meeting_id, target)
        return False

    if message_type == "remove-participant":
        target = signaling.registry.get(meeting_code, message["peer_id"])
        if target is None or target.peer_id == peer.peer_id:
            await signaling.send(peer, {"type": "error", "message": "Peer not found"})
            return False
        # Removal applies to the account, not one tab: every
        # connection of that user leaves, co-host rights are dropped,
        # the removal is persisted, and the passcode rotates so the
        # credentials they learned inside stop working.
        targets = [
            p
            for p in signaling.registry.peers(meeting_code)
            if p.user_id == target.user_id
        ]
        room = signaling.registry.room(meeting_code)
        if room is not None:
            room.cohosts.discard(target.user_id)
        signaling.registry.mark_removed(meeting_code, target.user_id)
        new_passcode = ""
        with SessionLocal() as db:
            meeting = db.get(Meeting, meeting_id)
            if meeting is not None:
                new_passcode = record_removal(db, meeting, target.user_id)
                rotated = {
                    "passcode": new_passcode,
                    "numeric_passcode": numeric_passcode(meeting),
                    "invite_pwd": invite_pwd(meeting),
                }
            else:
                rotated = {}
        for victim in targets:
            await signaling.send(
                victim,
                {
                    "type": "removed",
                    "message": f"You were removed from the meeting by {peer.display_name}.",
                },
            )
            signaling.registry.leave(meeting_code, victim.peer_id)
            await signaling.broadcast(
                meeting_code,
                {
                    "type": "participant-removed",
                    "peer_id": victim.peer_id,
                    "display_name": victim.display_name,
                },
                group=victim.group,
                include_hosts=True,
            )
            await signaling.broadcast(
                meeting_code,
                {"type": "peer-left", "peer_id": victim.peer_id},
                group=victim.group,
                include_hosts=True,
            )
            try:
                await victim.websocket.close(code=CLOSE_REMOVED)
            except Exception:
                pass
        _mark_participant_left(meeting_code, meeting_id, target)
        if rotated:
            for host_peer in signaling.registry.peers(meeting_code):
                if host_peer.owner:
                    await signaling.send(
                        host_peer, {"type": "passcode-rotated", **rotated}
                    )
        return False

    return False


async def _admit_peer(meeting_code: str, meeting_id: int, target: signaling.Peer) -> None:
    """Move one waiting peer into the meeting and announce them.

    Used by the host's Admit action and by turning the waiting room off,
    which admits everyone currently waiting.
    """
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
    admitted = [
        p.to_public()
        for p in signaling.registry.peers(meeting_code)
        if p.admission == "admitted"
        and p.peer_id != target.peer_id
        and (p.group == target.group or p.role == "host")
    ]
    await signaling.send(
        target,
        {
            "type": "admitted",
            "participants": admitted,
            "peer": target.to_public(),
            **_room_state(meeting_code, target),
        },
    )
    await signaling.broadcast(
        meeting_code,
        {"type": "peer-joined", "peer": target.to_public()},
        exclude_peer_id=target.peer_id,
        group=target.group,
        include_hosts=True,
    )
    # Admitted peers offer to the newcomer (existing-peers-offer rule):
    # they learn about them via peer-joined above.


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


def _permissions(meeting_code: str) -> dict:
    room = signaling.registry.room(meeting_code)
    return room.permissions if room else dict(signaling.DEFAULT_PERMISSIONS)


def _room_state(meeting_code: str, peer: signaling.Peer) -> dict:
    """Room-wide state a newly connected (admitted) client needs."""
    room = signaling.registry.room(meeting_code)
    if room is None or peer.admission != "admitted":
        return {"permissions": dict(signaling.DEFAULT_PERMISSIONS), "whiteboard": [], "breakouts": [], "whiteboard_open_by": None}
    opener = (
        signaling.registry.get(meeting_code, room.whiteboard_open_by)
        if room.whiteboard_open_by
        else None
    )
    return {
        "permissions": room.permissions,
        # Only this peer's session/breakout room strokes; the stored board
        # must not leak another room's drawing to a late joiner.
        "whiteboard": [s for s in room.whiteboard if s.get("group", 0) == peer.group],
        "breakouts": room.breakouts,
        "whiteboard_open_by": room.whiteboard_open_by
        if opener is not None and (opener.group == peer.group or peer.role == "host")
        else None,
    }


def _target(meeting_code: str, peer_id: str, actor: signaling.Peer) -> signaling.Peer | None:
    target = signaling.registry.get(meeting_code, peer_id)
    if target is None or target.peer_id == actor.peer_id or target.admission != "admitted":
        return None
    return target


async def _broadcast_breakouts(meeting_code: str) -> None:
    room = signaling.registry.room(meeting_code)
    if room is None:
        return
    await signaling.broadcast(
        meeting_code,
        {
            "type": "breakouts",
            "rooms": room.breakouts,
            "groups": {
                p.peer_id: p.group
                for p in room.peers.values()
                if p.admission == "admitted"
            },
        },
    )


def _store_display_name(meeting_id: int, target: signaling.Peer) -> None:
    with SessionLocal() as db:
        row = db.scalar(
            select(Participant)
            .where(
                Participant.meeting_id == meeting_id,
                Participant.user_id == target.user_id,
                Participant.left_at.is_(None),
            )
            .order_by(Participant.joined_at.desc())
        )
        if row is not None:
            row.display_name = target.display_name
            db.commit()
