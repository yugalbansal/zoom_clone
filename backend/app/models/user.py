from datetime import datetime, timezone

from sqlalchemy import DateTime, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base


def utcnow() -> datetime:
    # Stored as naive UTC everywhere so SQLite comparisons stay consistent.
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        # Personal Meeting IDs are unique when set; guests carry "".
        Index(
            "uq_users_personal_meeting_code",
            "personal_meeting_code",
            unique=True,
            sqlite_where=text("personal_meeting_code != ''"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    # Profile preferences (profile page).
    phone: Mapped[str] = mapped_column(String(32), default="", nullable=False, server_default="")
    timezone: Mapped[str] = mapped_column(
        String(64), default="Asia/Kolkata", nullable=False, server_default="Asia/Kolkata"
    )
    language: Mapped[str] = mapped_column(String(64), default="English", nullable=False, server_default="English")
    # Bumped to revoke every outstanding session cookie ("sign out of all").
    token_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False, server_default="0")
    # Personal Meeting ID shown on the profile page ("Use this ID for
    # instant meetings"); minted at registration, 11 digits like a meeting.
    personal_meeting_code: Mapped[str] = mapped_column(
        String(11), default="", nullable=False, server_default=""
    )
    # Per-user settings as JSON (allowlist in app.services.settings).
    settings_json: Mapped[str] = mapped_column(Text, default="", nullable=False, server_default="")

    meetings = relationship("Meeting", back_populates="host")
    participations = relationship("Participant", back_populates="user")
