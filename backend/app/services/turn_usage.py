"""TURN relay usage bookkeeping (monthly estimate)."""

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.turn_usage import TurnUsageMonthly


def current_month() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m")


def record_relay_bytes(db: Session, delta: int) -> None:
    """Add one client's relay-byte delta to this month's total."""
    if delta <= 0:
        return
    month = current_month()
    row = db.scalar(select(TurnUsageMonthly).where(TurnUsageMonthly.month == month))
    if row is None:
        row = TurnUsageMonthly(month=month, relay_bytes=0)
        db.add(row)
    row.relay_bytes += delta
    db.commit()


def usage_summary(db: Session) -> dict:
    month = current_month()
    row = db.scalar(select(TurnUsageMonthly).where(TurnUsageMonthly.month == month))
    relay_bytes = int(row.relay_bytes) if row else 0
    allowance_gb = get_settings().turn_allowance_gb
    relay_gb = relay_bytes / 1_000_000_000
    return {
        "month": month,
        "relay_bytes": relay_bytes,
        "relay_gb": round(relay_gb, 3),
        "allowance_gb": allowance_gb,
        "percent": round(relay_gb / allowance_gb * 100, 2) if allowance_gb else 0.0,
    }
