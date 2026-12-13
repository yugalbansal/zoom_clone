"""LiveKit SFU integration: room tokens and host-control enforcement.

Media runs through a LiveKit selective forwarding unit when one is
configured: each participant uploads once and the SFU forwards to
subscribers, so meeting cost stops growing with the square of the
participant count (the mesh fallback uploads one copy per peer).
The FastAPI WebSocket remains the app plane (chat, reactions,
permissions, waiting room, breakout state); LiveKit carries only
audio, video and screen share.

This module is the server half of that split:

- Access tokens are short-lived HS256 JWTs (PyJWT, already a
  dependency) whose video grants mirror the meeting permission
  model. A token is minted only for a participant the signaling
  layer has already admitted, so the waiting room gates media
  exactly as it gates presence.
- Host controls that must bind even against a modified client
  (mute a published track, remove a participant) go through the
  LiveKit RoomService Twirp HTTP API with a room-admin token.
"""

from __future__ import annotations

import json
import logging
import time

import httpx
import jwt

from app.core.config import Settings

logger = logging.getLogger(__name__)

TOKEN_TTL_SECONDS = 6 * 60 * 60
ADMIN_TTL_SECONDS = 5 * 60


class LiveKitError(Exception):
    """The SFU could not be reached or rejected the request."""


def livekit_configured(settings: Settings) -> bool:
    return bool(
        settings.livekit_url.strip()
        and settings.livekit_api_key.strip()
        and settings.livekit_api_secret.strip()
    )


def room_name(meeting_code: str, group: int) -> str:
    """LiveKit room for a meeting session or one of its breakouts."""
    return meeting_code if group == 0 else f"{meeting_code}-b{group}"


def build_grants(role: str, permissions: dict) -> dict:
    """Video grants for one admitted participant.

    Hosts and co-hosts may publish every source. Participants get
    camera and microphone, plus screen share only while the host
    allows participant sharing — enforced by the SFU itself, so a
    modified client cannot publish a screen track the host turned
    off. Data publishing stays off: chat and app events travel over
    the FastAPI WebSocket, never through the SFU.
    """
    sources = ["camera", "microphone"]
    if role == "host" or permissions.get("share_screen", True):
        sources += ["screen_share", "screen_share_audio"]
    return {
        "roomJoin": True,
        "canPublish": True,
        "canSubscribe": True,
        "canPublishData": False,
        "canPublishSources": sources,
        "canUpdateOwnMetadata": False,
    }


def mint_access_token(
    settings: Settings,
    *,
    room: str,
    identity: str,
    name: str,
    role: str,
    owner: bool,
    peer_id: str,
    permissions: dict,
) -> str:
    now = int(time.time())
    grants = build_grants(role, permissions)
    grants["room"] = room
    payload = {
        "iss": settings.livekit_api_key,
        "sub": identity,
        "nbf": now,
        "exp": now + TOKEN_TTL_SECONDS,
        "name": name,
        # The peer id lets other clients map this SFU participant to
        # the tile they already render from WebSocket presence.
        "metadata": json.dumps({"role": role, "owner": owner, "peer_id": peer_id}),
        "video": grants,
    }
    return jwt.encode(payload, settings.livekit_api_secret, algorithm="HS256")


def _http_base(settings: Settings) -> str:
    url = settings.livekit_url.strip().rstrip("/")
    if url.startswith("wss://"):
        return "https://" + url[len("wss://"):]
    if url.startswith("ws://"):
        return "http://" + url[len("ws://"):]
    return url


def _admin_token(settings: Settings, room: str) -> str:
    now = int(time.time())
    payload = {
        "iss": settings.livekit_api_key,
        "sub": "backend",
        "nbf": now,
        "exp": now + ADMIN_TTL_SECONDS,
        "video": {"roomAdmin": True, "room": room},
    }
    return jwt.encode(payload, settings.livekit_api_secret, algorithm="HS256")


def _twirp(settings: Settings, room: str, method: str, body: dict) -> dict:
    url = f"{_http_base(settings)}/twirp/livekit.RoomService/{method}"
    try:
        response = httpx.post(
            url,
            json=body,
            headers={"Authorization": f"Bearer {_admin_token(settings, room)}"},
            timeout=5.0,
        )
    except httpx.HTTPError as error:
        raise LiveKitError(f"LiveKit unreachable: {error}") from error
    if response.status_code != 200:
        raise LiveKitError(
            f"LiveKit {method} failed with {response.status_code}: {response.text[:200]}"
        )
    return response.json() if response.content else {}


def list_participants(settings: Settings, room: str) -> list[dict]:
    result = _twirp(settings, room, "ListParticipants", {"room": room})
    return result.get("participants", [])


def find_mic_track_sid(participant: dict) -> str | None:
    """The published microphone track of one SFU participant, if any."""
    for track in participant.get("tracks", []):
        if track.get("source") == "MICROPHONE" or (
            track.get("type") == "AUDIO" and track.get("source") in (None, "")
        ):
            return track.get("sid")
    return None


def mute_published_track(
    settings: Settings, room: str, identity: str, track_sid: str, muted: bool
) -> None:
    _twirp(
        settings,
        room,
        "MutePublishedTrack",
        {"room": room, "identity": identity, "track_sid": track_sid, "muted": muted},
    )


def remove_participant(settings: Settings, room: str, identity: str) -> None:
    _twirp(
        settings,
        room,
        "RemoveParticipant",
        {"room": room, "identity": identity},
    )
