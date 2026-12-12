from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.models.user import utcnow


class Participant(Base):
    __tablename__ = "participants"
    __table_args__ = (
        CheckConstraint("role IN ('host', 'participant')", name="ck_participants_role"),
        CheckConstraint(
            "admission IN ('admitted', 'waiting')", name="ck_participants_admission"
        ),
        # One active row per account per meeting, enforced by the
        # database so concurrent joins cannot create duplicates.
        Index(
            "uq_participants_active_user",
            "meeting_id",
            "user_id",
            unique=True,
            sqlite_where=text("left_at IS NULL AND user_id IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    meeting_id: Mapped[int] = mapped_column(ForeignKey("meetings.id"), index=True, nullable=False)
    # Nullable on purpose: a guest can join from an invite link with only a
    # display name, which is a real Zoom flow.
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    role: Mapped[str] = mapped_column(String(20), default="participant", nullable=False)
    joined_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    # NULL means the participant is still in the meeting.
    left_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Waiting-room admission: "waiting" participants exist in the DB but are
    # not in the live room until the host admits them over the socket.
    admission: Mapped[str] = mapped_column(
        String(20), default="admitted", nullable=False, server_default="admitted"
    )
    # Hash of the meeting passcode this row was admitted under. A
    # rejoin may skip the passcode only while it still matches, so
    # rotating the passcode revokes stale REST-only rows immediately.
    passcode_hash: Mapped[str] = mapped_column(
        String(64), default="", nullable=False, server_default=""
    )

    meeting = relationship("Meeting", back_populates="participants")
    user = relationship("User", back_populates="participations")


class MeetingRemoval(Base):
    """A host removal, persisted so it survives restarts.

    The live room also keeps removals in memory for the socket layer,
    but this row is what stops the account rejoining after the process
    restarts or the room empties.
    """

    __tablename__ = "meeting_removals"
    __table_args__ = (
        UniqueConstraint("meeting_id", "user_id", name="uq_meeting_removals_meeting_user"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    meeting_id: Mapped[int] = mapped_column(
        ForeignKey("meetings.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    removed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
