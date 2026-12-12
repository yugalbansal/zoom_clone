"""Tiny in-process rate limiter for auth-sensitive endpoints.

Single backend instance (SQLite + in-memory rooms), so an in-process
sliding window is sufficient and avoids a Redis dependency. Keys combine
the client address with an optional subject (email, meeting code). For
the most abuse-prone buckets a second, address-independent subject limit
also applies, so rotating source addresses cannot reset the counter for
one account or meeting.

Client addresses come from the socket by default. ``X-Forwarded-For``
is only honoured when ``TRUSTED_PROXY_COUNT`` says how many proxies in
front of this process append to it (Railway's edge is one): the address
that many hops from the end of the chain is the one the outermost
trusted proxy actually saw, which a client cannot spoof by sending its
own header.
"""

import time
from collections import deque

from fastapi import HTTPException, Request, status

from app.core.config import get_settings

_WINDOW_SECONDS = 60
_LIMITS: dict[str, tuple[int, int]] = {
    # endpoint bucket -> (max hits per client address + subject, window)
    "login": (10, _WINDOW_SECONDS),
    "signup": (5, _WINDOW_SECONDS),
    "demo": (10, _WINDOW_SECONDS),
    "invite_lookup": (30, _WINDOW_SECONDS),
    "invite_join": (10, _WINDOW_SECONDS),
    "meeting_join": (20, _WINDOW_SECONDS),
    "meeting_create": (30, _WINDOW_SECONDS),
    "workspace_write": (60, _WINDOW_SECONDS),
    "public_write": (10, _WINDOW_SECONDS),
    "public_read": (60, _WINDOW_SECONDS),
    "feedback": (10, _WINDOW_SECONDS),
    "ice_servers": (30, _WINDOW_SECONDS),
}

# Address-independent ceilings per subject (email or meeting code). These
# stop distributed guessing against one account/meeting even when every
# attempt arrives from a different address.
_GLOBAL_LIMITS: dict[str, tuple[int, int]] = {
    "login": (30, _WINDOW_SECONDS),
    "signup": (10, _WINDOW_SECONDS),
    "invite_join": (30, _WINDOW_SECONDS),
    "meeting_join": (60, _WINDOW_SECONDS),
    "public_write": (60, _WINDOW_SECONDS),
    "feedback": (20, _WINDOW_SECONDS),
}

_MAX_KEYS = 20_000

_hits: dict[str, deque[float]] = {}


def _client_ip(request: Request) -> str:
    trusted = get_settings().trusted_proxy_count
    if trusted > 0:
        forwarded = request.headers.get("x-forwarded-for", "")
        chain = [part.strip() for part in forwarded.split(",") if part.strip()]
        if chain:
            # The entry `trusted` hops from the end was written by the
            # outermost trusted proxy; anything before it is client text.
            index = max(0, len(chain) - trusted)
            return chain[index]
    return request.client.host if request.client else "unknown"


def _check_key(key: str, limit: int, window: int, now: float) -> None:
    queue = _hits.get(key)
    if queue is None:
        if len(_hits) >= _MAX_KEYS:
            _prune(now)
        queue = _hits[key] = deque()
    while queue and now - queue[0] >= window:
        queue.popleft()
    if len(queue) >= limit:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many attempts. Please wait a minute and try again.",
        )
    queue.append(now)


def _prune(now: float) -> None:
    """Drop keys whose windows have fully expired (bounds memory)."""
    for key in [k for k, q in _hits.items() if not q or now - q[-1] >= 3600]:
        del _hits[key]


def check_rate_limit(request: Request, bucket: str, extra_key: str = "") -> None:
    limit, window = _LIMITS.get(bucket, (30, _WINDOW_SECONDS))
    subject = extra_key.strip().lower()
    now = time.monotonic()
    _check_key(f"{bucket}:{_client_ip(request)}:{subject}", limit, window, now)
    global_limit = _GLOBAL_LIMITS.get(bucket)
    if global_limit is not None and subject:
        _check_key(f"{bucket}:global:{subject}", global_limit[0], global_limit[1], now)
