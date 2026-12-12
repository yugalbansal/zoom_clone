from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.database import get_db
from app.models.user import User

COOKIE_NAME = "access_token"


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
        return False
    try:
        return bcrypt.checkpw(raw, password_hash.encode())
    except (ValueError, TypeError):
        return False


def create_access_token(user_id: int, token_version: int = 0) -> str:
    settings = get_settings()
    expires = datetime.now(timezone.utc) + timedelta(days=settings.jwt_expire_days)
    return jwt.encode(
        {"sub": str(user_id), "exp": expires, "tv": token_version},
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
        secure=settings.cookie_secure,
        max_age=settings.jwt_expire_days * 24 * 60 * 60,
        path="/",
    )


def clear_auth_cookie(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        key=COOKIE_NAME,
        httponly=True,
        samesite=settings.cookie_samesite,
        secure=settings.cookie_secure,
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
    try:
        payload = jwt.decode(access_token, get_settings().jwt_secret, algorithms=["HS256"])
        return int(payload["sub"]), int(payload.get("tv", 0))
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def request_token(request: Request) -> str | None:
    """Read the session token from the Authorization header or the cookie.

    The cookie works when frontend and API share a site. Browsers that
    block third-party cookies (Safari, incognito windows) drop it when the
    frontend (Vercel) and the API (Railway) live on different sites, so the
    frontend also sends the same JWT as a Bearer header. Both carry the
    exact same token and pass the same checks.
    """
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        token = header[7:].strip()
        if token:
            return token
    return request.cookies.get(COOKIE_NAME)


def issue_token(user: User) -> str:
    return create_access_token(user.id, getattr(user, "token_version", 0) or 0)


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    """Resolve the logged-in user from the Bearer header or cookie, or 401."""
    access_token = request_token(request)
    if not access_token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    claims = token_claims(access_token)
    if claims is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session")
    user_id, token_version = claims
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User no longer exists")
    # "Sign out of all sessions" bumps token_version; older cookies die here.
    if token_version != (getattr(user, "token_version", 0) or 0):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session has been revoked")
    return user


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
