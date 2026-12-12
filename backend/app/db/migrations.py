"""Idempotent additive migrations for the SQLite production database.

`create_all` only creates missing tables, so columns added after a database
already exists need an explicit `ALTER TABLE`. Each migration here checks
whether the column/table already exists and does nothing when it does, which
keeps startup safe on fresh, seeded, and long-lived Railway-volume databases
alike. (If this project moves to Postgres, replace this with Alembic.)
"""

from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

# (table, column, "ADD COLUMN <definition>") — definition uses SQLite syntax.
_COLUMN_ADDS: list[tuple[str, str, str]] = [
    ("users", "phone", "phone VARCHAR(32) NOT NULL DEFAULT ''"),
    ("users", "timezone", "timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata'"),
    ("users", "language", "language VARCHAR(64) NOT NULL DEFAULT 'English'"),
    ("users", "token_version", "token_version INTEGER NOT NULL DEFAULT 0"),
    ("users", "personal_meeting_code", "personal_meeting_code VARCHAR(11) NOT NULL DEFAULT ''"),
    ("meetings", "passcode", "passcode VARCHAR(16) NOT NULL DEFAULT ''"),
    ("meetings", "waiting_room_enabled", "waiting_room_enabled INTEGER NOT NULL DEFAULT 0"),
    ("meetings", "host_video_on", "host_video_on INTEGER NOT NULL DEFAULT 0"),
    ("meetings", "participant_video_on", "participant_video_on INTEGER NOT NULL DEFAULT 0"),
    ("meetings", "chat_enabled", "chat_enabled INTEGER NOT NULL DEFAULT 1"),
    ("meetings", "join_anytime", "join_anytime INTEGER NOT NULL DEFAULT 0"),
    ("meetings", "mute_on_entry", "mute_on_entry INTEGER NOT NULL DEFAULT 0"),
    ("meetings", "auto_record", "auto_record INTEGER NOT NULL DEFAULT 0"),
    ("meetings", "locked", "locked INTEGER NOT NULL DEFAULT 0"),
    ("meetings", "recurrence_parent_id", "recurrence_parent_id INTEGER"),
    ("meetings", "recurrence_rule", "recurrence_rule VARCHAR(255) NOT NULL DEFAULT ''"),
    ("meetings", "invitees", "invitees TEXT NOT NULL DEFAULT ''"),
    ("participants", "admission", "admission VARCHAR(20) NOT NULL DEFAULT 'admitted'"),
]


def run_migrations(engine) -> None:
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    with engine.begin() as conn:
        for table, column, definition in _COLUMN_ADDS:
            if table not in existing_tables:
                continue
            columns = {c["name"] for c in inspector.get_columns(table)}
            if column not in columns:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {definition}"))


def backfill_personal_codes(db: Session) -> None:
    """Give pre-existing users (seeded demo etc.) a personal meeting code."""
    from app.models.user import User
    from app.services.meetings import generate_meeting_code

    for user in db.query(User).all():
        if not user.personal_meeting_code:
            user.personal_meeting_code = generate_meeting_code()
    db.commit()
