from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.ratelimit import check_rate_limit
from app.core.security import (
    clear_auth_cookie,
    create_ws_ticket,
    get_account_user,
    get_current_user,
    issue_token,
    request_tokens,
    revoke_token,
    set_auth_cookie,
)
from app.db.database import get_db
from app.models.user import User
from app.schemas.auth import LoginRequest, SignupRequest, UpdateProfileRequest, UserResponse
from app.schemas.meeting import format_meeting_code
from app.services import auth as auth_service

router = APIRouter(prefix="/api/auth", tags=["auth"])


def with_token(user: User) -> UserResponse:
    response = to_response(user)
    response.access_token = issue_token(user)
    return response


def to_response(user: User) -> UserResponse:
    personal = getattr(user, "personal_meeting_code", "") or ""
    return UserResponse(
        id=user.id,
        name=user.name,
        email=user.email,
        is_demo=auth_service.is_demo_email(user.email),
        phone=getattr(user, "phone", "") or "",
        timezone=getattr(user, "timezone", "Asia/Kolkata") or "Asia/Kolkata",
        language=getattr(user, "language", "English") or "English",
        personal_meeting_code=personal,
        personal_meeting_formatted=format_meeting_code(personal) if len(personal) == 11 else "",
    )


@router.post("/signup", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    check_rate_limit(request, "signup", payload.email)
    user = auth_service.signup(db, payload)
    set_auth_cookie(response, user)
    return with_token(user)


@router.post("/login", response_model=UserResponse)
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    check_rate_limit(request, "login", payload.email)
    user = auth_service.login(db, payload)
    set_auth_cookie(response, user)
    return with_token(user)


@router.post("/demo", response_model=UserResponse)
def demo_login(request: Request, response: Response, db: Session = Depends(get_db)):
    # The assignment assumes a default signed-in user: the SPA calls this
    # when a visitor has no session and has not explicitly signed out.
    check_rate_limit(request, "demo")
    user = auth_service.demo_login(db)
    set_auth_cookie(response, user)
    return with_token(user)


@router.post("/logout")
def logout(request: Request, response: Response):
    # Revoke the presented token itself, not just the cookie: the SPA
    # also holds the token as a Bearer fallback, and a copied token
    # must stop working when its owner signs out.
    for token in request_tokens(request):
        revoke_token(token)
    clear_auth_cookie(response)
    return {"detail": "Logged out"}


@router.post("/logout-all", response_model=UserResponse)
def logout_all(
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    """Revoke every session cookie for this account, then clear this one.

    Bumping token_version invalidates all outstanding JWTs, including other
    devices; the caller gets the same cleared-cookie response as logout.
    """
    current_user.token_version = (getattr(current_user, "token_version", 0) or 0) + 1
    db.commit()
    db.refresh(current_user)
    clear_auth_cookie(response)
    return to_response(current_user)


@router.get("/me", response_model=UserResponse)
def me(current_user: User = Depends(get_current_user)):
    return to_response(current_user)


@router.post("/ws-ticket")
def ws_ticket(current_user: User = Depends(get_current_user)):
    """Mint a 60-second ticket for the meeting WebSocket handshake."""
    return {"ticket": create_ws_ticket(current_user)}


@router.patch("/me", response_model=UserResponse)
def update_me(
    payload: UpdateProfileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    if payload.name is not None:
        current_user.name = payload.name
    if payload.phone is not None:
        current_user.phone = payload.phone.strip()
    if payload.timezone is not None:
        current_user.timezone = payload.timezone.strip()
    if payload.language is not None:
        current_user.language = payload.language.strip()
    db.commit()
    db.refresh(current_user)
    return to_response(current_user)
