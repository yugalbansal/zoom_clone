"""In-memory room registry for WebSocket signaling, presence and chat.

WebRTC media flows peer-to-peer; this server only relays the small JSON
messages peers need to find each other (offer/answer/ICE), plus presence,
chat and host actions. Keeping rooms in memory is deliberate for a single
backend instance: it is simple and fast, but it means the backend cannot
be scaled to multiple instances without moving this registry to a shared
pub/sub such as Redis, because two instances would hold different rooms.
"""

import json
import time
import uuid
from collections import deque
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
    # Non-verbal feedback (yes/no/slow down/speed up/away) and the host
    # actions that manage hands and feedback.
    "feedback",
    "lower-hand",
    "clear-feedback",
    "ask-unmute",
    # Liveness: the client answers server pings and reports whether
    # the person is interacting or speaking; idle-extend answers the
    # inactivity countdown. turn-usage carries relay byte deltas.
    "pong",
    "activity",
    "idle-extend",
    "turn-usage",
    # Receiver-driven quality request: "your video is hurting my
    # connection; pause or lower it for me".
    "quality",
    "ai-request",
    "waiting-room",
    "lock-meeting",
    "chat-permission",
    # Live captions: each client transcribes its own microphone with the
    # browser speech API and shares the text; the server only relays it.
    "caption",
    # Shared whiteboard: strokes are kept per room so late joiners see them.
    "whiteboard-stroke",
    "whiteboard-clear",
    # Rename yourself (when allowed) or, as host, another participant.
    "rename",
    # Screen-share presence, used for "one participant shares at a time".
    "share-state",
    # Host-only controls.
    "mute-participant",
    "ask-start-video",
    "lower-hand",
    "clear-feedback",
    "ask-unmute",
    "make-host",
    "revoke-host",
    "permissions",
    "breakout-open",
    "breakout-close",
    "breakout-broadcast",
    "breakout-join",
    "breakout-assign",
    # Open or close the shared whiteboard for everyone in the room.
    "whiteboard-share",
}
# Host controls checked on the server against the peer's role.
HOST_TYPES = {
    "mute-all",
    "remove-participant",
    "admit-participant",
    "waiting-room",
    "lock-meeting",
    "chat-permission",
    "mute-participant",
    "ask-start-video",
    "lower-hand",
    "clear-feedback",
    "ask-unmute",
    "make-host",
    "revoke-host",
    "permissions",
    "breakout-open",
    "breakout-close",
    "breakout-broadcast",
    "breakout-assign",
}
MAX_CAPTION_LENGTH = 500
MAX_NAME_LENGTH = 120
MAX_STROKE_POINTS = 2000
MAX_WHITEBOARD_STROKES = 3000
MAX_BREAKOUT_ROOMS = 20
# Relayed SDP/ICE payloads are small; anything larger is abuse, not a call.
MAX_RELAY_BYTES = 65_536
MAX_FRAME_BYTES = 131_072
MAX_PEERS_PER_USER = 3
# Per-peer sliding-window limits: (max messages, window seconds).
RATE_LIMITS = {
    "chat": (20, 10),
    "caption": (30, 10),
    "whiteboard-stroke": (240, 10),
    "reaction": (20, 10),
    "feedback": (20, 10),
    "raise-hand": (20, 10),
    "turn-usage": (5, 60),
    "relay": (300, 10),
    "overall": (500, 10),
}
# The six meeting-reaction emojis and the persistent non-verbal feedback
# kinds, matching Zoom's React menu.
REACTION_EMOJIS = {"👏", "👍", "❤️", "😂", "😮", "🎉"}
FEEDBACK_KINDS = {"yes", "no", "slow", "speed", "away"}
# How long an emoji reaction stays on a tile and in the panel.
REACTION_SECONDS = 10
# Participant permissions the host can toggle (Host tools > permissions).
DEFAULT_PERMISSIONS = {
    "unmute_self": True,
    "start_video": True,
    "rename_self": True,
    "share_screen": True,
    "share_multiple": False,
    # As in Zoom, participants view a shared whiteboard; the host lets them
    # draw on it (Host tools > Allow participants to: Whiteboard).
    "whiteboard": False,
    # Opening a whiteboard forces it onto everyone's screen, so only the
    # host (or a co-host) may start one unless the host allows all
    # participants to initiate whiteboards.
    "whiteboard_share": False,
    "captions": True,
    "notes": True,
    "ai_summary": True,
    "ai_questions": True,
    # Host may let participants take over an active share (Zoom's
    # "who can start sharing when someone else is sharing").
    "share_takeover_all": False,
    # Host/co-hosts may rename participants.
    "rename_participants": True,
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
    # Queue position among raised hands (lower raised earlier), so the
    # host can call on people in the order they signalled.
    hand_order: int | None = None
    # Persistent non-verbal feedback ("yes", "slow", ...), or None.
    feedback: str | None = None
    # Current emoji reaction and when it expires (monotonic clock).
    reaction_emoji: str | None = None
    reaction_until: float = 0.0
    # Set by a host's Ask to Unmute: lets this peer unmute once even
    # when participants may not unmute themselves.
    unmute_allowed_once: bool = False
    # Last time (monotonic) anything arrived from this peer; a peer
    # silent past the configured limit counts as dropped.
    last_seen: float = field(default_factory=time.monotonic)
    # "admitted" peers are in the room; "waiting" peers hold a socket but
    # receive/send no media or chat until the host admits them.
    admission: str = "admitted"
    # 0 is the main session; 1..N are breakout rooms. WebRTC connections,
    # chat and captions are scoped to peers with the same group.
    group: int = 0
    # The breakout room the host assigned this peer to. Assignment is
    # an invitation: the peer joins (group changes) only when they
    # accept, unless the host opened with auto-move.
    assigned_group: int | None = None
    sharing: bool = False
    # The meeting's owner (its host account). Co-hosts also have role
    # "host" but owner False, so they cannot demote or remove the owner.
    owner: bool = False
    # Sliding windows for the per-peer rate limits (not shared).
    rate_windows: dict[str, deque] = field(default_factory=dict)

    def to_public(self) -> dict:
        """What other clients may see. Never expose the socket, email,
        or the sequential account id (peer_id is enough)."""
        return {
            "peer_id": self.peer_id,
            "display_name": self.display_name,
            "role": self.role,
            "muted": self.muted,
            "video_off": self.video_off,
            "hand_raised": self.hand_raised,
            "hand_order": self.hand_order,
            "feedback": self.feedback,
            "reaction": self.reaction_emoji
            if self.reaction_until > time.monotonic()
            else None,
            "admission": self.admission,
            "group": self.group,
            "assigned_group": self.assigned_group,
            "sharing": self.sharing,
            "owner": self.owner,
        }


@dataclass
class Room:
    peers: dict[str, Peer] = field(default_factory=dict)
    permissions: dict[str, bool] = field(default_factory=lambda: dict(DEFAULT_PERMISSIONS))
    whiteboard: list[dict] = field(default_factory=list)
    # Names of open breakout rooms (index + 1 is the group number).
    breakouts: list[str] = field(default_factory=list)
    # Host choices at breakout-open, mirroring Zoom's options.
    breakout_options: dict = field(
        default_factory=lambda: {
            "auto_move": False,
            "allow_return": True,
            "allow_choose": False,
            "auto_return": False,
        }
    )
    # Epoch seconds when a closing countdown returns everyone to main.
    breakout_closing_ends_at: float | None = None
    breakout_close_task: object = field(default=None, repr=False)
    # Breakout assignment per account, restored on reconnect so an
    # invitation (or room place) survives a dropped connection.
    user_assignments: dict[int, int] = field(default_factory=dict)
    # Idle-policy bookkeeping (monotonic clock): when the room became
    # live, when anyone last did something, the largest admitted
    # headcount seen, and when the room dropped to one person.
    # Host settings seeded when the room is created (see the WS
    # handshake); they govern chat audience, reactions, breakouts,
    # AI audiences and the inactivity policies for this meeting.
    chat_with: str = "everyone"
    auto_save_chat: bool = False
    reactions_enabled: bool = True
    reactions_allowed: list[str] = field(default_factory=list)
    breakout_enabled: bool = True
    ai_questions_who: str = "everyone"
    ai_summary_share: str = "everyone"
    feedback_enabled: bool = True
    inactivity_opt_out: bool = False
    cohost_manage_features: bool = True
    ai_participants_can_request: bool = True
    live_since: float | None = None
    last_activity_at: float = field(default_factory=time.monotonic)
    peak_admitted: int = 0
    single_since: float | None = None
    idle_warned: bool = False
    idle_deadline: float | None = None
    single_warned: bool = False
    max_warned: bool = False
    monitor_task: object = field(default=None, repr=False)
    # Accounts made co-host in this live session; they keep the role if
    # their connection drops and comes back.
    cohosts: set[int] = field(default_factory=set)
    # Peer id of whoever opened the shared whiteboard, or None when closed.
    whiteboard_open_by: str | None = None
    # Live session settings. The owner's toggles also persist to the
    # meeting row; a co-host's toggles apply to this session only, so
    # they cannot permanently reconfigure the owner's scheduled meeting.
    waiting_room_enabled: bool | None = None
    locked: bool | None = None
    chat_enabled: bool | None = None
    # Next raised-hand queue position to hand out.
    hand_counter: int = 0
    # Hand/feedback state per account, so a reconnecting participant
    # keeps their raised hand and queue place instead of starting over.
    user_feedback_state: dict[int, dict] = field(default_factory=dict)


class RoomRegistry:
    """meeting_code -> Room. One registry per process (see module note)."""

    def __init__(self) -> None:
        self._rooms: dict[str, Room] = {}
        # meeting_code -> user ids the host removed. Kept outside Room so it
        # survives the room emptying; a removed person cannot rejoin, as in
        # Zoom's default "allow removed participants to rejoin: off".
        self._removed: dict[str, set[int]] = {}
        # When an admitted participant's connection dropped (monotonic),
        # keyed by (meeting code, user id). A locked meeting lets them
        # back in during the reconnect grace window; a deliberate Leave
        # never records a drop.
        self._drops: dict[tuple[str, int], float] = {}

    def mark_removed(self, meeting_code: str, user_id: int) -> None:
        self._removed.setdefault(meeting_code, set()).add(user_id)
        self._drops.pop((meeting_code, user_id), None)

    def record_drop(self, meeting_code: str, user_id: int) -> None:
        self._drops[(meeting_code, user_id)] = time.monotonic()

    def drop_within_grace(self, meeting_code: str, user_id: int, seconds: float) -> bool:
        dropped_at = self._drops.get((meeting_code, user_id))
        if dropped_at is None:
            return False
        if time.monotonic() - dropped_at > seconds:
            self._drops.pop((meeting_code, user_id), None)
            return False
        return True

    def clear_drop(self, meeting_code: str, user_id: int) -> None:
        self._drops.pop((meeting_code, user_id), None)

    def is_removed(self, meeting_code: str, user_id: int) -> bool:
        return user_id in self._removed.get(meeting_code, set())

    def forget_meeting(self, meeting_code: str) -> None:
        self._removed.pop(meeting_code, None)
        for key in [key for key in self._drops if key[0] == meeting_code]:
            self._drops.pop(key, None)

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

    def room(self, meeting_code: str) -> Room | None:
        return self._rooms.get(meeting_code)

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
    meeting_code: str,
    message: dict,
    exclude_peer_id: str | None = None,
    group: int | None = None,
    include_hosts: bool = False,
) -> None:
    """Send to every admitted peer, optionally only one breakout group.

    Presence-style events pass ``include_hosts`` so hosts keep managing
    every room while participants only see their own session.
    """
    for peer in registry.peers(meeting_code):
        # The waiting room is a security boundary: waiting peers do not
        # receive chat, peer identities, media state, or meeting controls.
        if peer.peer_id == exclude_peer_id or peer.admission != "admitted":
            continue
        if group is not None and peer.group != group:
            if not (include_hosts and peer.role == "host"):
                continue
        await send(peer, message)


def rate_limited(peer: Peer, message_type: str) -> bool:
    """Sliding-window per-peer limit; True when the message is excess."""
    category = "relay" if message_type in RELAY_TYPES else message_type
    now = time.monotonic()
    for key in {category, "overall"}:
        limit, window = RATE_LIMITS.get(key, RATE_LIMITS["overall"])
        queue = peer.rate_windows.setdefault(key, deque())
        while queue and now - queue[0] >= window:
            queue.popleft()
        if len(queue) >= limit:
            return True
        queue.append(now)
    return False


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
        payload = raw.get("sdp") if message_type in ("offer", "answer") else raw.get("candidate")
        try:
            if len(json.dumps(payload)) > MAX_RELAY_BYTES:
                return None
        except (TypeError, ValueError):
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
    if message_type == "reaction" and raw.get("emoji") not in REACTION_EMOJIS:
        return None
    if message_type == "feedback":
        if raw.get("feedback") is not None and raw.get("feedback") not in FEEDBACK_KINDS:
            return None
    if message_type in ("lower-hand", "ask-unmute"):
        if not isinstance(raw.get("peer_id"), str) or not raw["peer_id"]:
            return None
    if message_type == "activity":
        if not isinstance(raw.get("interacted"), bool) or not isinstance(raw.get("speaking"), bool):
            return None
    if message_type == "quality":
        if not isinstance(raw.get("to"), str) or not raw["to"]:
            return None
        if raw.get("level") not in ("ok", "low", "pause"):
            return None
    if message_type == "turn-usage":
        # One minute of relayed media is well under this cap; anything
        # larger is a broken or hostile client inflating the estimate.
        if type(raw.get("bytes")) is not int or not 0 <= raw["bytes"] <= 200_000_000:
            return None
    if message_type in ("waiting-room", "lock-meeting", "chat-permission", "share-state"):
        if not isinstance(raw.get("enabled"), bool):
            return None
    if message_type == "caption":
        text = raw.get("text")
        if not isinstance(text, str) or not text.strip() or len(text) > MAX_CAPTION_LENGTH:
            return None
        if not isinstance(raw.get("final", False), bool):
            return None
    if message_type == "whiteboard-stroke":
        stroke = raw.get("stroke")
        if not _valid_stroke(stroke):
            return None
    if message_type == "rename":
        name = raw.get("name")
        if not isinstance(name, str) or not name.strip() or len(name.strip()) > MAX_NAME_LENGTH:
            return None
        if "peer_id" in raw and not isinstance(raw["peer_id"], str):
            return None
    if message_type == "whiteboard-share" and not isinstance(raw.get("enabled"), bool):
        return None
    if message_type in ("mute-participant", "ask-start-video", "make-host", "revoke-host"):
        if not isinstance(raw.get("peer_id"), str) or not raw["peer_id"]:
            return None
    if message_type == "permissions":
        values = raw.get("permissions")
        if not isinstance(values, dict) or not values:
            return None
        if any(key not in DEFAULT_PERMISSIONS or not isinstance(value, bool) for key, value in values.items()):
            return None
    if message_type == "breakout-open":
        rooms = raw.get("rooms")
        assignments = raw.get("assignments")
        if not isinstance(rooms, list) or not 1 <= len(rooms) <= MAX_BREAKOUT_ROOMS:
            return None
        if any(not isinstance(name, str) or not name.strip() or len(name) > 60 for name in rooms):
            return None
        if not isinstance(assignments, dict):
            return None
        if any(not isinstance(k, str) or type(v) is not int or not 0 <= v <= len(rooms) for k, v in assignments.items()):
            return None
    if message_type == "breakout-broadcast":
        text = raw.get("text")
        if not isinstance(text, str) or not text.strip() or len(text) > MAX_CHAT_LENGTH:
            return None
    if message_type == "breakout-join":
        if type(raw.get("group")) is not int or raw["group"] < 0:
            return None
    return raw


def _valid_stroke(stroke: object) -> bool:
    """A stroke is a colour, a width and normalised 0..1 points."""
    if not isinstance(stroke, dict):
        return False
    color = stroke.get("color")
    width = stroke.get("width")
    points = stroke.get("points")
    if not isinstance(color, str) or len(color) > 20:
        return False
    if isinstance(width, bool) or not isinstance(width, (int, float)) or not 0 < width <= 40:
        return False
    if not isinstance(points, list) or not 1 <= len(points) <= MAX_STROKE_POINTS:
        return False
    for point in points:
        if (
            not isinstance(point, list)
            or len(point) != 2
            or not all(
                not isinstance(v, bool) and isinstance(v, (int, float)) and 0 <= v <= 1
                for v in point
            )
        ):
            return False
    return True


def chat_message(peer: Peer, text: str) -> dict:
    """Build a chat event (in-memory only; never stored)."""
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
