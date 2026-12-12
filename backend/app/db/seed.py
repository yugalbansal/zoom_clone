from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.meeting import Meeting
from app.models.participant import Participant
from app.models.user import User, utcnow
from app.services.auth import DEMO_EMAIL, DEMO_NAME, DEMO_PASSWORD


def seed_if_empty(db: Session, app_env: str | None = None) -> None:
    """Insert sample data once, only when the database is empty.

    Hosting may wipe the SQLite file, so this runs on every startup and
    quietly does nothing when data already exists. Production never
    seeds: the sample accounts have passwords printed in the README,
    and demo visitors get their own throwaway workspace from the demo
    endpoint instead.
    """
    if app_env is None:
        from app.core.config import get_settings

        app_env = get_settings().app_env
    if app_env == "production":
        return
    if db.scalar(select(func.count()).select_from(User)):
        return

    now = utcnow()
    demo = User(name=DEMO_NAME, email=DEMO_EMAIL, password_hash=hash_password(DEMO_PASSWORD))
    priya = User(name="Priya Sharma", email="priya@example.com", password_hash=hash_password("Priya@1234"))
    arjun = User(name="Arjun Mehta", email="arjun@example.com", password_hash=hash_password("Arjun@1234"))
    db.add_all([demo, priya, arjun])
    db.flush()

    meetings = [
        Meeting(
            meeting_code="84120573916", host_id=demo.id, type="scheduled",
            title="Product sync", description="Weekly product and engineering sync.",
            start_time=now + timedelta(days=1, hours=2), duration_minutes=60,
            status="scheduled",
        ),
        Meeting(
            meeting_code="92746180532", host_id=demo.id, type="scheduled",
            title="Design review", description="Review the new dashboard mockups.",
            start_time=now + timedelta(days=3, hours=4), duration_minutes=45,
            status="scheduled",
        ),
        Meeting(
            meeting_code="76391820457", host_id=demo.id, type="scheduled",
            title="Sprint planning", description="Plan the next two-week sprint.",
            start_time=now - timedelta(days=1, hours=3), duration_minutes=90,
            status="ended",
        ),
        Meeting(
            meeting_code="61528473901", host_id=demo.id, type="instant",
            title="Quick catch-up", description="",
            start_time=now - timedelta(hours=5), duration_minutes=30,
            status="ended",
        ),
        Meeting(
            meeting_code="50937281644", host_id=priya.id, type="scheduled",
            title="Frontend guild", description="Shared learnings from the frontend team.",
            start_time=now - timedelta(days=2, hours=1), duration_minutes=60,
            status="ended",
        ),
    ]
    db.add_all(meetings)
    db.flush()

    # The demo user joined Priya's meeting, so it shows under Recent even
    # though the demo user was not the host.
    db.add_all([
        Participant(meeting_id=meetings[2].id, user_id=demo.id, display_name=demo.name,
                    role="host", joined_at=meetings[2].start_time,
                    left_at=meetings[2].start_time + timedelta(minutes=85)),
        Participant(meeting_id=meetings[2].id, user_id=arjun.id, display_name=arjun.name,
                    role="participant", joined_at=meetings[2].start_time,
                    left_at=meetings[2].start_time + timedelta(minutes=85)),
        Participant(meeting_id=meetings[4].id, user_id=priya.id, display_name=priya.name,
                    role="host", joined_at=meetings[4].start_time,
                    left_at=meetings[4].start_time + timedelta(minutes=55)),
        Participant(meeting_id=meetings[4].id, user_id=demo.id, display_name=demo.name,
                    role="participant", joined_at=meetings[4].start_time,
                    left_at=meetings[4].start_time + timedelta(minutes=55)),
    ])
    db.commit()
