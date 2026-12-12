"""In-memory room registry for WebSocket signaling, presence and chat.

WebRTC media flows peer-to-peer; this server only relays the small JSON
messages peers need to find each other (offer/answer/ICE), plus presence,
chat and host actions. Keeping rooms in memory is deliberate for a single
backend instance: it is simple and fast, but it means the backend cannot
be scaled to multiple instances without moving this registry to a shared
pub/sub such as Redis, because two instances would hold different rooms.
"""

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone

from fastapi import WebSocket

MAX_CHAT_LENGTH = 500
# Message types a client may send. Anything else is rejected so a buggy or
# hostile client cannot invent server-side actions.
CLIENT_MESSAGE_TYPES = {
    "offer",
    "answer",
    "ice-candidate",
    "chat",
    "media-state",
    "mute-all",
    "remove-participant",
    "admit-participant",
    "raise-hand",
    "reaction",
    "waiting-room",
    "lock-meeting",
    "chat-permission",
}
# Relayed only to the addressed peer, never broadcast: an offer meant for
# one peer is meaningless (and a privacy leak) to everyone else.
RELAY_TYPES = {"offer", "answer", "ice-candidate"}


@dataclass
class Peer:
    peer_id: str
    user_id: int
    display_name: str
    role: str  # "host" | "participant", decided from the database
    websocket: WebSocket
    muted: bool = False
    video_off: bool = False
    hand_raised: bool = False
    # "admitted" peers are in the room; "waiting" peers hold a socket but
    # receive/send no media or chat until the host admits them.
    admission: str = "admitted"

    def to_public(self) -> dict:
        """What other clients may see. Never expose the socket or email."""
        return {
            "peer_id": self.peer_id,
            "user_id": self.user_id,
            "display_name": self.display_name,
            "role": self.role,
            "muted": self.muted,
            "video_off": self.video_off,
            "hand_raised": self.hand_raised,
            "admission": self.admission,
        }


@dataclass
class Room:
    peers: dict[str, Peer] = field(default_factory=dict)


class RoomRegistry:
    """meeting_code -> Room. One registry per process (see module note)."""

    def __init__(self) -> None:
        self._rooms: dict[str, Room] = {}

    def join(self, meeting_code: str, peer: Peer) -> list[Peer]:
        """Add a peer and return the peers who were already present."""
        room = self._rooms.setdefault(meeting_code, Room())
        existing = list(room.peers.values())
        room.peers[peer.peer_id] = peer
        return existing

    def leave(self, meeting_code: str, peer_id: str) -> Peer | None:
        room = self._rooms.get(meeting_code)
        if room is None:
            return None
        peer = room.peers.pop(peer_id, None)
        if not room.peers:
            # Drop empty rooms so the registry does not grow forever.
            del self._rooms[meeting_code]
        return peer

    def get(self, meeting_code: str, peer_id: str) -> Peer | None:
        room = self._rooms.get(meeting_code)
        return room.peers.get(peer_id) if room else None

    def peers(self, meeting_code: str) -> list[Peer]:
        room = self._rooms.get(meeting_code)
        return list(room.peers.values()) if room else []


# Shared by every WebSocket connection in this process.
registry = RoomRegistry()


def new_peer_id() -> str:
    # A peer is one browser connection, not one account: the same user can
    # legitimately be present twice (two tabs, or the shared demo account),
    # so peer identity must be per-connection.
    return uuid.uuid4().hex


async def send(peer: Peer, message: dict) -> bool:
    """Send to one peer; return False instead of raising if it is gone."""
    try:
        await peer.websocket.send_json(message)
        return True
    except Exception:
        return False


async def broadcast(
    meeting_code: str, message: dict, exclude_peer_id: str | None = None
) -> None:
    for peer in registry.peers(meeting_code):
        # The waiting room is a security boundary: waiting peers do not
        # receive chat, peer identities, media state, or meeting controls.
        if peer.peer_id != exclude_peer_id and peer.admission == "admitted":
            await send(peer, message)


def validate_client_message(raw: object) -> dict | None:
    """Return the message if its shape is acceptable, else None.

    The server must not trust client-sent identity or role fields, so only
    the fields each message type actually needs are read, and the sender is
    always taken from the authenticated connection, never from the payload.
    """
    if not isinstance(raw, dict):
        return None
    message_type = raw.get("type")
    if message_type not in CLIENT_MESSAGE_TYPES:
        return None
    if message_type in RELAY_TYPES:
        if not isinstance(raw.get("to"), str) or not raw["to"]:
            return None
        if message_type in ("offer", "answer") and not isinstance(raw.get("sdp"), dict):
            return None
        if message_type == "ice-candidate" and not isinstance(raw.get("candidate"), dict):
            return None
    if message_type == "chat":
        text = raw.get("text")
        if not isinstance(text, str) or not text.strip():
            return None
        if len(text.strip()) > MAX_CHAT_LENGTH:
            return None
    if message_type == "media-state":
        if not isinstance(raw.get("muted"), bool) or not isinstance(raw.get("video_off"), bool):
            return None
    if message_type == "remove-participant":
        if not isinstance(raw.get("peer_id"), str) or not raw["peer_id"]:
            return None
    if message_type == "admit-participant":
        if not isinstance(raw.get("peer_id"), str) or not raw["peer_id"]:
            return None
    if message_type == "raise-hand":
        if not isinstance(raw.get("raised"), bool):
            return None
    if message_type == "reaction" and raw.get("emoji") not in {"👏", "👍", "❤️", "😂", "🎉", "☝️"}:
        return None
    if message_type in ("waiting-room", "lock-meeting", "chat-permission"):
        if not isinstance(raw.get("enabled"), bool):
            return None
    return raw


def chat_message(peer: Peer, text: str) -> dict:
    return {
        "type": "chat",
        "id": uuid.uuid4().hex,
        "sender_peer_id": peer.peer_id,
        "sender_name": peer.display_name,
        "text": text.strip(),
        # Chat is in-memory only: it exists while the meeting runs and is
        # not stored in the database, matching how Zoom treats in-meeting
        # chat for guests.
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
