"""Tiny in-process rate limiter for auth-sensitive endpoints.

Single backend instance (SQLite + in-memory rooms), so an in-process
sliding window is sufficient and avoids a Redis dependency. Keys are
IP-based, optionally combined with an email for login/signup.
"""

import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status

_WINDOW_SECONDS = 60
_LIMITS: dict[str, tuple[int, int]] = {
    # endpoint bucket -> (max hits, window seconds)
    "login": (10, _WINDOW_SECONDS),
    "signup": (5, _WINDOW_SECONDS),
    "demo": (10, _WINDOW_SECONDS),
    "invite_lookup": (30, _WINDOW_SECONDS),
    "invite_join": (10, _WINDOW_SECONDS),
    "meeting_join": (20, _WINDOW_SECONDS),
    "workspace_write": (60, _WINDOW_SECONDS),
    "public_write": (10, _WINDOW_SECONDS),
}

_hits: dict[str, deque[float]] = defaultdict(deque)


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def check_rate_limit(request: Request, bucket: str, extra_key: str = "") -> None:
    limit, window = _LIMITS.get(bucket, (30, _WINDOW_SECONDS))
    key = f"{bucket}:{_client_ip(request)}:{extra_key.lower()}"
    now = time.monotonic()
    queue = _hits[key]
    while queue and now - queue[0] >= window:
        queue.popleft()
    if len(queue) >= limit:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many attempts. Please wait a minute and try again.",
        )
    queue.append(now)
