"""Monthly TURN relay usage estimate.

Clients report relay bytes from their WebRTC stats; the server sums
them per calendar month (UTC). This is an estimate for the host's
Settings page — the TURN provider's own dashboard stays authoritative
(ExpressTURN's free plan allows 1,000 GB/month and exposes no usage
API).
"""

from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base
from app.models.user import utcnow


class TurnUsageMonthly(Base):
    __tablename__ = "turn_usage_monthly"
    __table_args__ = (UniqueConstraint("month", name="uq_turn_usage_month"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # "2026-12" (UTC).
    month: Mapped[str] = mapped_column(String(7), nullable=False)
    relay_bytes: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )
