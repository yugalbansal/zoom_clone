from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password, verify_password
from app.models.user import User
from app.schemas.auth import LoginRequest, SignupRequest

DEMO_EMAIL = "demo@zoomclone.app"
DEMO_PASSWORD = "Demo@1234"
DEMO_NAME = "Demo User"


def get_user_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email))


def signup(db: Session, payload: SignupRequest) -> User:
    if get_user_by_email(db, payload.email) is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
    user = User(
        name=payload.name,
        email=payload.email,
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def login(db: Session, payload: LoginRequest) -> User:
    user = get_user_by_email(db, payload.email)
    # Same message either way so the endpoint does not reveal which
    # emails are registered.
    if user is None or user.password_hash == "!" or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    return user


def demo_login(db: Session) -> User:
    """Log in the seeded demo user.

    The brief says to assume a default logged-in user, so reviewers land
    straight on the dashboard. This only ever returns the demo account;
    real accounts still need their own password. It would be removed
    before any real deployment.
    """
    user = get_user_by_email(db, DEMO_EMAIL)
    if user is None:
        user = User(name=DEMO_NAME, email=DEMO_EMAIL, password_hash=hash_password(DEMO_PASSWORD))
        db.add(user)
        db.commit()
        db.refresh(user)
    return user
