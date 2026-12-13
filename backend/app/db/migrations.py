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
    ("meetings", "notes_enabled", "notes_enabled INTEGER NOT NULL DEFAULT 1"),
    ("meetings", "ai_summary_enabled", "ai_summary_enabled INTEGER NOT NULL DEFAULT 1"),
    ("meetings", "ai_questions_enabled", "ai_questions_enabled INTEGER NOT NULL DEFAULT 1"),
    ("participants", "admission", "admission VARCHAR(20) NOT NULL DEFAULT 'admitted'"),
    ("participants", "passcode_hash", "passcode_hash VARCHAR(64) NOT NULL DEFAULT ''"),
    ("meetings", "last_started_at", "last_started_at DATETIME"),
    ("meetings", "deleted_at", "deleted_at DATETIME"),
    ("users", "settings_json", "settings_json TEXT NOT NULL DEFAULT ''"),
]


# Unique indexes added after launch. Each entry first removes the
# duplicates the index would reject (keeping the earliest row), then
# creates the index; both steps are no-ops once applied.
_INDEX_ADDS: list[tuple[str, str, str]] = [
    (
        "meeting_feedback",
        "DELETE FROM meeting_feedback WHERE id NOT IN "
        "(SELECT MIN(id) FROM meeting_feedback GROUP BY meeting_id, user_id)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_meeting_feedback_meeting_user "
        "ON meeting_feedback (meeting_id, user_id)",
    ),
    (
        "poll_responses",
        "DELETE FROM poll_responses WHERE id NOT IN "
        "(SELECT MIN(id) FROM poll_responses GROUP BY poll_id, responder_name)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_poll_responses_poll_responder "
        "ON poll_responses (poll_id, responder_name)",
    ),
    (
        "participants",
        "UPDATE participants SET left_at = joined_at WHERE left_at IS NULL "
        "AND user_id IS NOT NULL AND id NOT IN (SELECT MIN(id) FROM participants "
        "WHERE left_at IS NULL AND user_id IS NOT NULL GROUP BY meeting_id, user_id)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_participants_active_user "
        "ON participants (meeting_id, user_id) "
        "WHERE left_at IS NULL AND user_id IS NOT NULL",
    ),
    (
        "users",
        "UPDATE users SET personal_meeting_code = '' WHERE personal_meeting_code != '' "
        "AND id NOT IN (SELECT MIN(id) FROM users WHERE personal_meeting_code != '' "
        "GROUP BY personal_meeting_code)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_users_personal_meeting_code "
        "ON users (personal_meeting_code) WHERE personal_meeting_code != ''",
    ),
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
        for table, dedupe_sql, index_sql in _INDEX_ADDS:
            if table not in existing_tables:
                continue
            conn.execute(text(dedupe_sql))
            conn.execute(text(index_sql))


def backfill_personal_codes(db: Session) -> None:
    """Give pre-existing users (seeded demo etc.) a personal meeting code."""
    from sqlalchemy import select

    from app.models.meeting import Meeting
    from app.models.user import User
    from app.services.meetings import generate_meeting_code

    taken = {
        code
        for code in db.scalars(
            select(User.personal_meeting_code).where(User.personal_meeting_code != "")
        )
    }
    taken.update(db.scalars(select(Meeting.meeting_code)))
    for user in db.query(User).all():
        if user.personal_meeting_code:
            continue
        for _ in range(10):
            code = generate_meeting_code()
            if code not in taken:
                user.personal_meeting_code = code
                taken.add(code)
                break
    db.commit()
