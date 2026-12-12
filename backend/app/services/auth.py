import secrets
from datetime import timedelta

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import hash_password, verify_password
from app.models.meeting import Meeting
from app.models.participant import Participant
from app.models.user import User, utcnow
from app.schemas.auth import LoginRequest, SignupRequest

DEMO_EMAIL = "demo@zoomclone.app"
DEMO_PASSWORD = "Demo@1234"
DEMO_NAME = "Demo User"
DEMO_VISITOR_DOMAIN = "zoomclone.app"

# A throwaway hash verified (and discarded) for unknown emails so login does
# the same bcrypt work whether or not the account exists.
_DUMMY_HASH = hash_password("not-a-real-password-for-timing")


def is_demo_email(email: str) -> bool:
    return email == DEMO_EMAIL or (
        email.startswith("demo+") and email.endswith(f"@{DEMO_VISITOR_DOMAIN}")
    )


def _mint_personal_code(db: Session) -> str:
    from app.services.meetings import generate_meeting_code

    for _ in range(10):
        code = generate_meeting_code()
        taken_user = db.scalar(
            select(User).where(User.personal_meeting_code == code)
        )
        taken_meeting = db.scalar(
            select(Meeting).where(Meeting.meeting_code == code)
        )
        if taken_user is None and taken_meeting is None:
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
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Password is too long (max 72 bytes)",
        )
    for _ in range(3):
        user = User(
            name=payload.name,
            email=payload.email,
            password_hash=password_hash,
            personal_meeting_code=_mint_personal_code(db),
        )
        db.add(user)
        try:
            db.commit()
            db.refresh(user)
            return user
        except IntegrityError:
            db.rollback()
            # A concurrent signup with the same email won the race; the
            # unique constraint is the source of truth, not the pre-check.
            if get_user_by_email(db, payload.email) is not None:
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    "An account with this email already exists",
                )
    raise HTTPException(
        status.HTTP_409_CONFLICT, "An account with this email already exists"
    )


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


def _seed_demo_workspace(db: Session, user: User) -> None:
    """Sample meetings for one demo visitor, owned by that visitor."""
    from app.services.meetings import generate_meeting_code

    now = utcnow()

    def unique_code() -> str:
        for _ in range(10):
            code = generate_meeting_code()
            if db.scalar(select(Meeting).where(Meeting.meeting_code == code)) is None:
                return code
        return generate_meeting_code()

    meetings = [
        Meeting(
            meeting_code=unique_code(), host_id=user.id, type="scheduled",
            title="Product sync", description="Weekly product and engineering sync.",
            start_time=now + timedelta(days=1, hours=2), duration_minutes=60,
            status="scheduled",
        ),
        Meeting(
            meeting_code=unique_code(), host_id=user.id, type="scheduled",
            title="Design review", description="Review the new dashboard mockups.",
            start_time=now + timedelta(days=3, hours=4), duration_minutes=45,
            status="scheduled",
        ),
        Meeting(
            meeting_code=unique_code(), host_id=user.id, type="scheduled",
            title="Sprint planning", description="Plan the next two-week sprint.",
            start_time=now - timedelta(days=1, hours=3), duration_minutes=90,
            status="ended",
        ),
        Meeting(
            meeting_code=unique_code(), host_id=user.id, type="instant",
            title="Quick catch-up", description="",
            start_time=now - timedelta(hours=5), duration_minutes=30,
            status="ended",
        ),
    ]
    # One ended meeting hosted by someone else, so Recent shows a
    # joined meeting as well as hosted ones.
    sample_host = User(
        name="Priya Sharma",
        email=f"priya+{secrets.token_hex(4)}@guest.invalid",
        password_hash="!",
    )
    db.add(sample_host)
    db.flush()
    guild = Meeting(
        meeting_code=unique_code(), host_id=sample_host.id, type="scheduled",
        title="Frontend guild", description="Shared learnings from the frontend team.",
        start_time=now - timedelta(days=2, hours=1), duration_minutes=60,
        status="ended",
    )
    meetings.append(guild)
    db.add_all(meetings)
    db.flush()
    for meeting in meetings[2:4]:
        db.add(
            Participant(
                meeting_id=meeting.id, user_id=user.id, display_name=user.name,
                role="host", joined_at=meeting.start_time,
                left_at=meeting.start_time + timedelta(minutes=30),
            )
        )
    db.add_all([
        Participant(
            meeting_id=guild.id, user_id=sample_host.id, display_name=sample_host.name,
            role="host", joined_at=guild.start_time,
            left_at=guild.start_time + timedelta(minutes=55),
        ),
        Participant(
            meeting_id=guild.id, user_id=user.id, display_name=user.name,
            role="participant", joined_at=guild.start_time,
            left_at=guild.start_time + timedelta(minutes=55),
        ),
    ])
    db.commit()


def demo_login(db: Session) -> User:
    """Start a demo session for one visitor.

    The assignment assumes a default signed-in user, so the SPA calls
    this when a visitor has no session. Each visitor gets their own
    throwaway demo account with its own sample meetings: a single
    shared demo account would let any visitor edit, end or delete
    every other visitor's meetings and revoke their sessions.
    """
    user = User(
        name=DEMO_NAME,
        email=f"demo+{secrets.token_hex(8)}@{DEMO_VISITOR_DOMAIN}",
        password_hash="!",
        personal_meeting_code=_mint_personal_code(db),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    _seed_demo_workspace(db, user)
    return user
