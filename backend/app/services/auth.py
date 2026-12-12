from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password, verify_password
from app.models.user import User
from app.schemas.auth import LoginRequest, SignupRequest

DEMO_EMAIL = "demo@zoomclone.app"
DEMO_PASSWORD = "Demo@1234"
DEMO_NAME = "Demo User"

# A throwaway hash verified (and discarded) for unknown emails so login does
# the same bcrypt work whether or not the account exists.
_DUMMY_HASH = hash_password("not-a-real-password-for-timing")


def _mint_personal_code(db: Session) -> str:
    from app.services.meetings import generate_meeting_code

    for _ in range(5):
        code = generate_meeting_code()
        taken = db.scalar(
            select(User).where(User.personal_meeting_code == code)
        )
        if taken is None:
            return code
    return ""


def get_user_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email))


def signup(db: Session, payload: SignupRequest) -> User:
    if get_user_by_email(db, payload.email) is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
    try:
        password_hash = hash_password(payload.password)
    except ValueError:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Password is too long (max 72 bytes)",
        )
    user = User(
        name=payload.name,
        email=payload.email,
        password_hash=password_hash,
        personal_meeting_code=_mint_personal_code(db),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def login(db: Session, payload: LoginRequest) -> User:
    user = get_user_by_email(db, payload.email)
    # Same message and same bcrypt work either way so the endpoint does not
    # reveal which emails are registered.
    if user is None or user.password_hash == "!":
        verify_password(payload.password, _DUMMY_HASH)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    return user


def demo_login(db: Session) -> User:
    """Log in the seeded demo user.

    Only reached when a visitor explicitly clicks the existing "Open demo"
    link; nothing signs a browser in automatically any more. This only ever
    returns the demo account; real accounts still need their own password.
    """
    user = get_user_by_email(db, DEMO_EMAIL)
    if user is None:
        user = User(
            name=DEMO_NAME,
            email=DEMO_EMAIL,
            password_hash=hash_password(DEMO_PASSWORD),
            personal_meeting_code=_mint_personal_code(db),
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    return user
