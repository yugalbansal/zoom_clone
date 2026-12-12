"""Contacts, persistent chats, scheduler booking pages and availability polls.

These back the Workplace Chat/Contacts pages and the Scheduler pages, which
previously kept everything in browser state. Rows are per-user; nothing here
is shared between accounts.
"""

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.models.user import utcnow


class Contact(Base):
    __tablename__ = "contacts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    starred: Mapped[bool] = mapped_column(Integer, default=0, nullable=False, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class ChatConversation(Base):
    """One chat thread owned by a user, with one other party by name/email."""

    __tablename__ = "chat_conversations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), index=True, nullable=False
    )
    peer_name: Mapped[str] = mapped_column(String(120), nullable=False)
    peer_email: Mapped[str] = mapped_column(String(255), default="", nullable=False, server_default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    messages = relationship(
        "ChatMessageRow", back_populates="conversation", cascade="all, delete-orphan",
        order_by="ChatMessageRow.created_at",
    )


class ChatMessageRow(Base):
    __tablename__ = "chat_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    conversation_id: Mapped[int] = mapped_column(
        ForeignKey("chat_conversations.id"), index=True, nullable=False
    )
    sender: Mapped[str] = mapped_column(String(20), nullable=False)  # "me" | "peer"
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    conversation = relationship("ChatConversation", back_populates="messages")


class BookingPage(Base):
    """A Scheduler booking page: a public slug where others book a slot."""

    __tablename__ = "booking_pages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), default="one-on-one", nullable=False)
    active: Mapped[bool] = mapped_column(Integer, default=1, nullable=False, server_default="1")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    user = relationship("User")


class AvailabilityPoll(Base):
    __tablename__ = "availability_polls"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    timezone: Mapped[str] = mapped_column(
        String(64), default="Asia/Kolkata", nullable=False, server_default="Asia/Kolkata"
    )
    # JSON list of ISO slot starts the host offered.
    slots_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False, server_default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class PollResponse(Base):
    """One invitee's chosen slot on an availability poll."""

    __tablename__ = "poll_responses"
    __table_args__ = (
        UniqueConstraint("poll_id", "responder_name", name="uq_poll_responses_poll_responder"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    poll_id: Mapped[int] = mapped_column(
        ForeignKey("availability_polls.id"), index=True, nullable=False
    )
    responder_name: Mapped[str] = mapped_column(String(120), nullable=False)
    chosen_slot: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
