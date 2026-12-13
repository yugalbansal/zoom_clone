"""ICE server configuration for the browser's RTCPeerConnection.

STUN lets two browsers find their public addresses; it is enough when both
sit behind ordinary home routers. Phones on mobile data (carrier-grade NAT)
and many campus or office networks need a TURN relay as well, otherwise the
call connects (chat and presence work over the WebSocket) but no audio or
video ever arrives. TURN credentials are minted here, short-lived, so no
long-term secret ships in the frontend bundle.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import re
import time
import urllib.request

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.ratelimit import check_rate_limit
from app.core.security import get_account_user, get_current_user, is_guest_user
from pydantic import BaseModel

from app.services import livekit as livekit_service
from app.services import meetings as meeting_service
from app.services import signaling
from app.services.turn_usage import usage_summary
from app.db.database import get_db
from app.models import User
from app.models.meeting import Meeting
from app.models.participant import Participant

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/rtc", tags=["rtc"])

STUN_SERVERS = [
    {"urls": ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]},
    {"urls": "stun:stun.cloudflare.com:3478"},
]
CREDENTIAL_TTL_SECONDS = 6 * 60 * 60
# Provider responses are cached so a busy meeting does not call the
# provider once per participant.
_cache: dict[str, tuple[float, list[dict]]] = {}


def _split(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


def _post_json(url: str, token: str, body: dict) -> dict:
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=5) as response:  # noqa: S310 - fixed https host
        return json.loads(response.read())


def _get_json(url: str) -> object:
    with urllib.request.urlopen(url, timeout=5) as response:  # noqa: S310 - fixed https host
        return json.loads(response.read())


def _cloudflare(key_id: str, token: str) -> list[dict]:
    data = _post_json(
        f"https://rtc.live.cloudflare.com/v1/turn/keys/{key_id}/credentials/generate-ice-servers",
        token,
        {"ttl": CREDENTIAL_TTL_SECONDS},
    )
    servers = data.get("iceServers", [])
    return servers if isinstance(servers, list) else [servers]


def _metered(domain: str, api_key: str) -> list[dict]:
    domain = domain.removeprefix("https://").strip("/")
    data = _get_json(f"https://{domain}/api/v1/turn/credentials?apiKey={api_key}")
    return data if isinstance(data, list) else []


def _coturn_rest(urls: list[str], secret: str, user_id: int) -> list[dict]:
    """TURN REST API (coturn use-auth-secret): username = expiry:user."""
    username = f"{int(time.time()) + CREDENTIAL_TTL_SECONDS}:{user_id}"
    digest = hmac.new(secret.encode(), username.encode(), hashlib.sha1).digest()
    return [{"urls": urls, "username": username, "credential": base64.b64encode(digest).decode()}]


def _drop_port_53(servers: list[dict]) -> list[dict]:
    """Remove TURN URLs on port 53: browsers refuse to use them, and a
    dead candidate only slows ICE down. Other URLs pass through."""
    cleaned: list[dict] = []
    for server in servers:
        if not isinstance(server, dict):
            continue
        urls = server.get("urls")
        if isinstance(urls, str):
            urls = [urls]
        if not isinstance(urls, list):
            continue
        kept = [
            url
            for url in urls
            if isinstance(url, str) and not re.search(r":53(?:\?|$)", url)
        ]
        if kept:
            cleaned.append({**server, "urls": kept})
    return cleaned


def _cached_provider(name: str, ttl_seconds: float, fetch) -> list[dict]:
    cached = _cache.get(name)
    if cached and cached[0] > time.time():
        return cached[1]
    servers = fetch()
    _cache[name] = (time.time() + ttl_seconds, servers)
    return servers


def turn_servers(user_id: int) -> list[dict]:
    """Relay servers from every configured provider, combined.

    Providers are unioned rather than first-match: a restrictive
    network may block one provider's ports and pass another's (for
    example TURN over TLS on 443 from Metered next to plain 3478 from
    a static server), and ICE picks whichever path works. A provider
    that errors is skipped; the rest still serve the call.
    """
    settings = get_settings()
    servers: list[dict] = []
    if settings.cloudflare_turn_key_id and settings.cloudflare_turn_api_token:
        try:
            servers += _cached_provider(
                "cloudflare",
                CREDENTIAL_TTL_SECONDS / 2,
                lambda: _cloudflare(settings.cloudflare_turn_key_id, settings.cloudflare_turn_api_token),
            )
        except Exception:
            logger.exception("Could not fetch Cloudflare TURN credentials")
    if settings.metered_turn_domain and settings.metered_turn_api_key:
        try:
            servers += _cached_provider(
                "metered",
                60 * 60,
                lambda: _metered(settings.metered_turn_domain, settings.metered_turn_api_key),
            )
        except Exception:
            logger.exception("Could not fetch Metered TURN credentials")
    urls = _split(settings.turn_urls)
    if urls and settings.turn_secret:
        servers += _coturn_rest(urls, settings.turn_secret, user_id)
    elif urls and settings.turn_username and settings.turn_credential:
        servers += [{"urls": urls, "username": settings.turn_username, "credential": settings.turn_credential}]
    return _drop_port_53(servers)


@router.get("/ice-servers")
def ice_servers(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    check_rate_limit(request, "ice_servers", user.email)
    if is_guest_user(user):
        # Guests may use the relay for the meeting they are in, not
        # harvest credentials for unrelated traffic.
        in_meeting = db.scalar(
            select(Participant.id)
            .join(Meeting, Meeting.id == Participant.meeting_id)
            .where(
                Participant.user_id == user.id,
                Participant.left_at.is_(None),
                Participant.admission == "admitted",
                Meeting.status != "ended",
            )
        )
        if in_meeting is None:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Join a meeting to get connection settings",
            )
    relays = turn_servers(user.id)
    return {"ice_servers": STUN_SERVERS + relays, "relay": bool(relays)}


class TokenRequest(BaseModel):
    code: str
    # The caller's WebSocket peer id, so the SFU identity can be
    # mapped to the tile other clients render. Optional: the server
    # falls back to any admitted connection of this account.
    peer_id: str | None = None


@router.post("/token")
def sfu_token(
    payload: TokenRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Mint a LiveKit room token for an admitted participant.

    The WebSocket app plane decides admission (waiting room, locks,
    removals); this endpoint only translates that decision into SFU
    grants. A participant still in the waiting room gets no token
    and therefore no media, and a removed participant's token
    requests stay refused even if they kept an old one.
    """
    check_rate_limit(request, "rtc_token", user.email)
    settings = get_settings()
    if not livekit_service.livekit_configured(settings):
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "SFU is not configured on this server",
        )
    meeting = meeting_service.get_meeting_by_code(db, payload.code)
    if meeting.deleted_at is not None or meeting.status == "ended":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This meeting has ended")
    if signaling.registry.is_removed(meeting.meeting_code, user.id):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You were removed from this meeting"
        )
    peers = [
        peer
        for peer in signaling.registry.peers(meeting.meeting_code)
        if peer.user_id == user.id
    ]
    peer = None
    if payload.peer_id:
        peer = next((p for p in peers if p.peer_id == payload.peer_id), None)
    if peer is None:
        peer = next((p for p in peers if p.admission == "admitted"), None)
    if peer is None or peer.admission != "admitted":
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Waiting for the host to admit you",
        )
    room = signaling.registry.room(meeting.meeting_code)
    permissions = room.permissions if room is not None else {}
    sfu_room = livekit_service.room_name(meeting.meeting_code, peer.group)
    token = livekit_service.mint_access_token(
        settings,
        room=sfu_room,
        identity=str(user.id),
        name=peer.display_name,
        role=peer.role,
        owner=peer.owner,
        peer_id=peer.peer_id,
        permissions=permissions,
    )
    return {
        "token": token,
        "url": settings.livekit_url,
        "room": sfu_room,
        "identity": str(user.id),
        "peer_id": peer.peer_id,
    }


@router.get("/usage")
def usage(
    _user: User = Depends(get_account_user),
    db: Session = Depends(get_db),
) -> dict:
    """This month's TURN relay estimate, summed from client reports.

    The TURN provider's own dashboard remains authoritative; this is
    the number the Settings page shows next to the free allowance.
    """
    return usage_summary(db)
