from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.models.user import utcnow


class Meeting(Base):
    __tablename__ = "meetings"
    __table_args__ = (
        CheckConstraint("type IN ('instant', 'scheduled')", name="ck_meetings_type"),
        CheckConstraint("status IN ('scheduled', 'live', 'ended')", name="ck_meetings_status"),
        Index("ix_meetings_host_start", "host_id", "start_time"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Public Zoom-style code (11 digits, no spaces). Kept separate from the
    # internal id so invite links never expose database row numbers.
    meeting_code: Mapped[str] = mapped_column(String(11), unique=True, index=True, nullable=False)
    host_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True, nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    start_time: Mapped[datetime] = mapped_column(DateTime, index=True, nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="scheduled", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    # Last time the meeting went live. A scheduled meeting may be
    # restarted within 30 days of its scheduled time or last start,
    # as in Zoom; after that its ID expires.
    last_started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Soft delete: hidden from the host's lists, join rejected, but
    # participants keep their history row.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # Security / admission options (schedule form). The passcode is a shared
    # meeting secret that Zoom shows in the invite and meeting details, so
    # it is stored as text (unlike account passwords, which are hashed).
    # It authenticates entry to one meeting only, not an account.
    passcode: Mapped[str] = mapped_column(String(16), default="", nullable=False, server_default="")
    waiting_room_enabled: Mapped[bool] = mapped_column(Integer, default=0, nullable=False, server_default="0")
    host_video_on: Mapped[bool] = mapped_column(Integer, default=0, nullable=False, server_default="0")
    participant_video_on: Mapped[bool] = mapped_column(Integer, default=0, nullable=False, server_default="0")
    chat_enabled: Mapped[bool] = mapped_column(Integer, default=1, nullable=False, server_default="1")
    join_anytime: Mapped[bool] = mapped_column(Integer, default=0, nullable=False, server_default="0")
    mute_on_entry: Mapped[bool] = mapped_column(Integer, default=0, nullable=False, server_default="0")
    auto_record: Mapped[bool] = mapped_column(Integer, default=0, nullable=False, server_default="0")
    # Room feature defaults chosen at schedule time; applied to the live
    # room's permissions when the room is first created.
    notes_enabled: Mapped[bool] = mapped_column(Integer, default=1, nullable=False, server_default="1")
    ai_summary_enabled: Mapped[bool] = mapped_column(Integer, default=1, nullable=False, server_default="1")
    ai_questions_enabled: Mapped[bool] = mapped_column(Integer, default=1, nullable=False, server_default="1")
    locked: Mapped[bool] = mapped_column(Integer, default=0, nullable=False, server_default="0")
    # Recurring series: occurrences share a parent id (the first occurrence).
    recurrence_parent_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    recurrence_rule: Mapped[str] = mapped_column(String(255), default="", nullable=False, server_default="")
    # Comma-separated invitee emails (lowercased). Informational for now:
    # Zoom would email them; this clone records who was invited.
    invitees: Mapped[str] = mapped_column(Text, default="", nullable=False, server_default="")

    host = relationship("User", back_populates="meetings")
    participants = relationship("Participant", back_populates="meeting", cascade="all, delete-orphan")
