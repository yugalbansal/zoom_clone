"""Per-user meeting notes ("My Notes") and post-meeting feedback.

Both belong to one user *and* one meeting, so each has two foreign keys.
Notes are unique per (meeting, user): saving again updates the same row.
"""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.models.user import utcnow


class MeetingNote(Base):
    __tablename__ = "meeting_notes"
    __table_args__ = (UniqueConstraint("meeting_id", "user_id", name="uq_meeting_notes_meeting_user"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    meeting_id: Mapped[int] = mapped_column(
        ForeignKey("meetings.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    content: Mapped[str] = mapped_column(Text, default="", nullable=False)
    # Captions collected while "Use meeting transcript" was on.
    transcript: Mapped[str] = mapped_column(Text, default="", nullable=False, server_default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    meeting = relationship("Meeting")


class MeetingChatMessage(Base):
    """A chat message kept because the host enabled auto-saving chats.

    Without that setting, in-meeting chat is relayed in memory only
    and nothing is stored.
    """

    __tablename__ = "meeting_chat_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    meeting_id: Mapped[int] = mapped_column(
        ForeignKey("meetings.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    display_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    audience: Mapped[str] = mapped_column(String(20), default="everyone", nullable=False)
    sent_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class MeetingFeedback(Base):
    __tablename__ = "meeting_feedback"
    __table_args__ = (
        CheckConstraint("rating IN ('good', 'bad')", name="ck_meeting_feedback_rating"),
        # One feedback per person per meeting; repeats update nothing
        # and are rejected instead of spamming the table.
        UniqueConstraint("meeting_id", "user_id", name="uq_meeting_feedback_meeting_user"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    meeting_id: Mapped[int] = mapped_column(
        ForeignKey("meetings.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    rating: Mapped[str] = mapped_column(String(10), nullable=False)
    comment: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
