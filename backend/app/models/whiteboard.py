"""Persisted whiteboard strokes, one row per meeting + breakout group.

The live room keeps strokes in memory for speed; this table is the
durable copy so boards survive restarts and can be listed on the
Whiteboards page. Strokes are stored as JSON (the same shape the
WebSocket relays), capped by the signaling layer.
"""

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base
from app.models.user import utcnow


class MeetingWhiteboard(Base):
    __tablename__ = "meeting_whiteboards"
    __table_args__ = (
        UniqueConstraint("meeting_id", "group_no", name="uq_whiteboards_meeting_group"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    meeting_id: Mapped[int] = mapped_column(
        ForeignKey("meetings.id", ondelete="CASCADE"), index=True, nullable=False
    )
    group_no: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    strokes_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )
