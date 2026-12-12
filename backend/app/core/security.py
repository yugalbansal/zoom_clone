import hashlib
import secrets
import time
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.database import get_db
from app.models.user import User

COOKIE_NAME = "access_token"

# Verified (and discarded) when a password is too long for bcrypt, so
# that path does the same work as a normal failed login instead of
# returning instantly and leaking a timing signal.
_TIMING_HASH = bcrypt.hashpw(b"timing-equalisation", bcrypt.gensalt())

# Hashes of session tokens revoked by an explicit logout, kept until
# the token would have expired anyway. In-process like the room
# registry: this backend runs as a single instance.
_revoked_tokens: dict[str, float] = {}


def _token_hash(access_token: str) -> str:
    return hashlib.sha256(access_token.encode()).hexdigest()


def revoke_token(access_token: str | None) -> None:
    """Invalidate one session token (logout) without touching others."""
    if not access_token:
        return
    try:
        payload = jwt.decode(
            access_token,
            get_settings().jwt_secret,
            algorithms=["HS256"],
            options={"verify_exp": False},
        )
        expires = float(payload.get("exp", time.time() + 3600))
    except (jwt.PyJWTError, TypeError, ValueError):
        expires = time.time() + 3600
    now = time.time()
    for key in [k for k, exp in _revoked_tokens.items() if exp <= now]:
        del _revoked_tokens[key]
    _revoked_tokens[_token_hash(access_token)] = expires


def hash_password(password: str) -> str:
    # bcrypt silently truncates beyond 72 bytes; reject longer instead of
    # quietly weakening the credential the user thinks they set. Signup
    # allows up to 128 chars, so enforce at the hashing boundary too.
    raw = password.encode()
    if len(raw) > 72:
        raise ValueError("Password is too long (max 72 bytes)")
    return bcrypt.hashpw(raw, bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str) -> bool:
    raw = password.encode()
    if len(raw) > 72:
        bcrypt.checkpw(b"timing-equalisation", _TIMING_HASH)
        return False
    try:
        return bcrypt.checkpw(raw, password_hash.encode())
    except (ValueError, TypeError):
        return False


def create_access_token(user_id: int, token_version: int = 0) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expires = now + timedelta(days=settings.jwt_expire_days)
    return jwt.encode(
        {
            "sub": str(user_id),
            "iat": now,
            "exp": expires,
            "tv": token_version,
            "jti": secrets.token_hex(16),
            "purpose": "session",
        },
        settings.jwt_secret,
        algorithm="HS256",
    )


def set_auth_cookie(response: Response, user: User) -> None:
    settings = get_settings()
    response.set_cookie(
        key=COOKIE_NAME,
        value=create_access_token(user.id, getattr(user, "token_version", 0) or 0),
        httponly=True,  # page JavaScript must never be able to read the token
        samesite=settings.cookie_samesite,
        secure=settings.effective_cookie_secure,
        max_age=settings.jwt_expire_days * 24 * 60 * 60,
        path="/",
    )


def clear_auth_cookie(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        key=COOKIE_NAME,
        httponly=True,
        samesite=settings.cookie_samesite,
        secure=settings.effective_cookie_secure,
        path="/",
    )


def user_id_from_token(access_token: str | None) -> int | None:
    """Decode a session token to a user id, or None if it is not valid.

    Shared by REST (which turns None into a 401) and the WebSocket
    handshake (which turns it into a close code), so both transports accept
    exactly the same cookie and no second credential exists to leak.
    """
    claims = token_claims(access_token)
    if claims is None:
        return None
    return claims[0]


def token_claims(access_token: str | None) -> tuple[int, int] | None:
    """Return (user_id, token_version) or None for a missing/bad token."""
    if not access_token:
        return None
    if _token_hash(access_token) in _revoked_tokens:
        return None
    try:
        payload = jwt.decode(
            access_token,
            get_settings().jwt_secret,
            algorithms=["HS256"],
            options={"require": ["exp", "sub"]},
        )
        # Purpose-scoped tokens (WebSocket tickets) are not session tokens
        # and must never authenticate REST calls.
        if payload.get("purpose") not in (None, "session"):
            return None
        return int(payload["sub"]), int(payload.get("tv", 0))
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def create_ws_ticket(user: User) -> str:
    """Short-lived WebSocket handshake ticket (60 seconds).

    Browsers cannot set headers on a WebSocket, and cross-site cookies
    are not always sent, so the socket needs a credential in the URL.
    A 60-second purpose-scoped ticket keeps the 7-day session token out
    of proxy/access logs: a leaked ticket is useless almost immediately
    and cannot call REST endpoints.
    """
    expires = datetime.now(timezone.utc) + timedelta(seconds=60)
    return jwt.encode(
        {
            "sub": str(user.id),
            "exp": expires,
            "tv": getattr(user, "token_version", 0) or 0,
            "purpose": "ws",
        },
        get_settings().jwt_secret,
        algorithm="HS256",
    )


def ws_ticket_claims(ticket: str | None) -> tuple[int, int] | None:
    """Return (user_id, token_version) for a valid WS ticket, else None."""
    if not ticket:
        return None
    try:
        payload = jwt.decode(
            ticket,
            get_settings().jwt_secret,
            algorithms=["HS256"],
            options={"require": ["exp", "sub"]},
        )
        if payload.get("purpose") != "ws":
            return None
        return int(payload["sub"]), int(payload.get("tv", 0))
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def _bearer_token(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        token = header[7:].strip()
        if token:
            return token
    return None


def request_token(request: Request) -> str | None:
    """Read the session token from the Authorization header or the cookie.

    The cookie works when frontend and API share a site. Browsers that
    block third-party cookies (Safari, incognito windows) drop it when the
    frontend (Vercel) and the API (Railway) live on different sites, so the
    frontend also sends the same JWT as a Bearer header. Both carry the
    exact same token and pass the same checks.
    """
    return _bearer_token(request) or request.cookies.get(COOKIE_NAME)


def request_tokens(request: Request) -> list[str]:
    """Every credential the request carries, Bearer first."""
    tokens = []
    bearer = _bearer_token(request)
    if bearer:
        tokens.append(bearer)
    cookie = request.cookies.get(COOKIE_NAME)
    if cookie and cookie not in tokens:
        tokens.append(cookie)
    return tokens


def issue_token(user: User) -> str:
    return create_access_token(user.id, getattr(user, "token_version", 0) or 0)


def is_guest_user(user: User) -> bool:
    """Throwaway account minted for an invite-link visitor."""
    return (user.email or "").endswith("@guest.invalid")


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    """Resolve the logged-in user from the Bearer header or cookie, or 401.

    Both credentials are tried: a stale Bearer header must not shadow a
    valid cookie (or the other way round) and lock the user out.
    """
    tokens = request_tokens(request)
    if not tokens:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    saw_revoked = False
    for access_token in tokens:
        claims = token_claims(access_token)
        if claims is None:
            continue
        user_id, token_version = claims
        user = db.get(User, user_id)
        if user is None:
            continue
        # "Sign out of all sessions" bumps token_version; older cookies die here.
        if token_version != (getattr(user, "token_version", 0) or 0):
            saw_revoked = True
            continue
        return user
    if saw_revoked:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session has been revoked")
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session")


def get_account_user(current_user: User = Depends(get_current_user)) -> User:
    """A real account, not a guest invite session.

    Guests exist so an invite visitor can join one meeting; they must
    not be able to create meetings, booking pages or contacts, or mint
    TURN credentials outside a meeting they are in.
    """
    if is_guest_user(current_user):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Guest sessions can only join meetings. Create an account for this.",
        )
    return current_user


def user_from_token(db: Session, access_token: str | None) -> User | None:
    """Optional-cookie variant used by invite-join and the WS handshake."""
    claims = token_claims(access_token)
    if claims is None:
        return None
    user_id, token_version = claims
    user = db.get(User, user_id)
    if user is None or token_version != (getattr(user, "token_version", 0) or 0):
        return None
    return user
