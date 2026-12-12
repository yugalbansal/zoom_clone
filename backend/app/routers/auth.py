from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.core.security import clear_auth_cookie, get_current_user, set_auth_cookie
from app.db.database import get_db
from app.models.user import User
from app.schemas.auth import LoginRequest, SignupRequest, UserResponse
from app.services import auth as auth_service

router = APIRouter(prefix="/api/auth", tags=["auth"])


def to_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        name=user.name,
        email=user.email,
        is_demo=user.email == auth_service.DEMO_EMAIL,
    )


@router.post("/signup", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, response: Response, db: Session = Depends(get_db)):
    user = auth_service.signup(db, payload)
    set_auth_cookie(response, user)
    return to_response(user)


@router.post("/login", response_model=UserResponse)
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)):
    user = auth_service.login(db, payload)
    set_auth_cookie(response, user)
    return to_response(user)


@router.post("/demo", response_model=UserResponse)
def demo_login(response: Response, db: Session = Depends(get_db)):
    user = auth_service.demo_login(db)
    set_auth_cookie(response, user)
    return to_response(user)


@router.post("/logout")
def logout(response: Response):
    clear_auth_cookie(response)
    return {"detail": "Logged out"}


@router.get("/me", response_model=UserResponse)
def me(current_user: User = Depends(get_current_user)):
    return to_response(current_user)
