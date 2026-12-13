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
import time
import urllib.request

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.ratelimit import check_rate_limit
from app.core.security import get_account_user, get_current_user, is_guest_user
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


def turn_servers(user_id: int) -> list[dict]:
    settings = get_settings()
    try:
        if settings.cloudflare_turn_key_id and settings.cloudflare_turn_api_token:
            cached = _cache.get("cloudflare")
            if cached and cached[0] > time.time():
                return cached[1]
            servers = _cloudflare(settings.cloudflare_turn_key_id, settings.cloudflare_turn_api_token)
            _cache["cloudflare"] = (time.time() + CREDENTIAL_TTL_SECONDS / 2, servers)
            return servers
        if settings.metered_turn_domain and settings.metered_turn_api_key:
            cached = _cache.get("metered")
            if cached and cached[0] > time.time():
                return cached[1]
            servers = _metered(settings.metered_turn_domain, settings.metered_turn_api_key)
            _cache["metered"] = (time.time() + 60 * 60, servers)
            return servers
    except Exception:  # provider down: fall back to STUN rather than fail the call
        logger.exception("Could not fetch TURN credentials")
        return []
    urls = _split(settings.turn_urls)
    if urls and settings.turn_secret:
        return _coturn_rest(urls, settings.turn_secret, user_id)
    if urls and settings.turn_username and settings.turn_credential:
        return [{"urls": urls, "username": settings.turn_username, "credential": settings.turn_credential}]
    return []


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
