"""Meeting lifecycle: restartable scheduled meetings, 30-day expiry,
and host soft-delete (Zoom's Upcoming / Previous model)."""

from datetime import timedelta

from fastapi.testclient import TestClient

from app.db.database import SessionLocal
from app.main import app
from app.models.meeting import Meeting
from app.models.user import utcnow


def signup_client(email: str) -> TestClient:
    client = TestClient(app)
    response = client.post(
        "/api/auth/signup",
        json={"name": email.split("@")[0].title(), "email": email, "password": "Password123"},
    )
    assert response.status_code == 201, response.text
    return client


def _schedule(client, **overrides):
    payload = {
        "title": "Lifecycle",
        "start_time": (utcnow() + timedelta(hours=2)).isoformat(),
        "duration_minutes": 30,
        "passcode_enabled": False,
        "waiting_room": False,
    }
    payload.update(overrides)
    response = client.post("/api/meetings/schedule", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def _join(client, code, name="Guest"):
    return client.post(f"/api/meetings/{code}/join", json={"display_name": name})


def _backdate(code, *, start_days_ago=None, started_days_ago=None):
    with SessionLocal() as db:
        meeting = db.query(Meeting).filter_by(meeting_code=code).one()
        if start_days_ago is not None:
            meeting.start_time = utcnow() - timedelta(days=start_days_ago)
        if started_days_ago is not None:
            meeting.last_started_at = utcnow() - timedelta(days=started_days_ago)
        db.commit()


def test_host_can_restart_ended_scheduled_meeting(client):
    host = signup_client("host@x.io")
    guest = signup_client("guest@x.io")
    meeting = _schedule(host)
    code = meeting["meeting_code"]

    assert _join(host, code, "Host").status_code == 200
    assert _join(guest, code).status_code == 200
    assert host.post(f"/api/meetings/{code}/end").status_code == 200

    # A participant cannot restart it before the host does.
    blocked = _join(guest, code)
    assert blocked.status_code == 400
    assert "Ask the host to start it again" in blocked.text

    restarted = _join(host, code, "Host")
    assert restarted.status_code == 200, restarted.text
    assert restarted.json()["status"] == "live"
    assert restarted.json()["last_started_at"] is not None

    # And the participant can join the new session.
    assert _join(guest, code).status_code == 200


def test_restart_clears_prior_session_removals(client):
    host = signup_client("host@x.io")
    guest = signup_client("guest@x.io")
    meeting = _schedule(host)
    code = meeting["meeting_code"]
    assert _join(host, code, "Host").status_code == 200
    guest_join = _join(guest, code)
    assert guest_join.status_code == 200

    with SessionLocal() as db:
        from app.models.participant import Participant
        from app.services.meetings import record_removal

        row = (
            db.query(Participant)
            .filter_by(meeting_id=meeting["id"])
            .order_by(Participant.id.desc())
            .first()
        )
        stored = db.get(Meeting, meeting["id"])
        record_removal(db, stored, row.user_id)

    assert _join(guest, code).status_code == 403
    assert host.post(f"/api/meetings/{code}/end").status_code == 200
    restarted = _join(host, code, "Host")
    assert restarted.status_code == 200
    # New session: the old removal no longer applies. The passcode
    # rotated at removal still guards entry, so the guest proves the
    # current one (which only the host can read).
    passcode = restarted.json()["passcode"]
    assert passcode
    response = guest.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Guest", "passcode": passcode},
    )
    assert response.status_code == 200, response.text


def test_ended_instant_meeting_cannot_restart(client):
    host = signup_client("host@x.io")
    created = host.post("/api/meetings/instant", json={"title": "Quick"})
    assert created.status_code == 201
    code = created.json()["meeting_code"]
    assert host.post(f"/api/meetings/{code}/end").status_code == 200
    response = _join(host, code, "Host")
    assert response.status_code == 400
    assert "has ended" in response.text


def test_scheduled_meeting_expires_after_30_days(client):
    host = signup_client("host@x.io")
    meeting = _schedule(host)
    code = meeting["meeting_code"]
    _backdate(code, start_days_ago=31)

    response = _join(host, code, "Host")
    assert response.status_code == 410
    assert "expired" in response.text

    upcoming = host.get("/api/meetings/upcoming").json()
    assert all(row["meeting_code"] != code for row in upcoming)
    previous = host.get("/api/meetings/recent").json()
    row = next(row for row in previous if row["meeting_code"] == code)
    assert row["expired"] is True


def test_recent_restart_extends_expiry_window(client):
    host = signup_client("host@x.io")
    meeting = _schedule(host)
    code = meeting["meeting_code"]
    assert _join(host, code, "Host").status_code == 200
    assert host.post(f"/api/meetings/{code}/end").status_code == 200
    # Scheduled 40 days ago, but started 2 days ago: still valid.
    _backdate(code, start_days_ago=40, started_days_ago=2)
    assert _join(host, code, "Host").status_code == 200


def test_past_due_scheduled_stays_in_upcoming(client):
    host = signup_client("host@x.io")
    meeting = _schedule(host)
    code = meeting["meeting_code"]
    _backdate(code, start_days_ago=1)
    upcoming = host.get("/api/meetings/upcoming").json()
    assert any(row["meeting_code"] == code for row in upcoming)
    previous = host.get("/api/meetings/recent").json()
    assert all(row["meeting_code"] != code for row in previous)


def test_soft_delete_hides_from_host_keeps_participant_history(client):
    host = signup_client("host@x.io")
    guest = signup_client("guest@x.io")
    meeting = _schedule(host)
    code = meeting["meeting_code"]
    assert _join(host, code, "Host").status_code == 200
    assert _join(guest, code).status_code == 200
    assert host.post(f"/api/meetings/{code}/end").status_code == 200

    assert host.delete(f"/api/meetings/{code}").status_code == 200

    assert host.get(f"/api/meetings/{code}").status_code == 404
    assert host.delete(f"/api/meetings/{code}").status_code == 404
    host_previous = host.get("/api/meetings/recent").json()
    assert all(row["meeting_code"] != code for row in host_previous)

    guest_previous = guest.get("/api/meetings/recent").json()
    row = next(row for row in guest_previous if row["meeting_code"] == code)
    assert row["deleted"] is True

    response = _join(guest, code)
    assert response.status_code == 410
    assert "deleted" in response.text


def test_stale_live_meeting_is_ended_by_reconciliation(client):
    """A meeting left "live" by a restart (no room, old activity) is
    ended at startup reconciliation; a recently active one is not."""
    from app.models.participant import Participant
    from app.services.meetings import reconcile_stale_live_meetings

    host = signup_client("stale-host@x.io")
    stale = _schedule(host, title="Stale")
    fresh = _schedule(host, title="Fresh")
    assert _join(host, stale["meeting_code"], "Host").status_code == 200
    assert _join(host, fresh["meeting_code"], "Host").status_code == 200

    # The stale meeting last saw activity 12 hours ago.
    with SessionLocal() as db:
        meeting = db.query(Meeting).filter_by(meeting_code=stale["meeting_code"]).one()
        meeting.start_time = utcnow() - timedelta(hours=12)
        meeting.last_started_at = utcnow() - timedelta(hours=12)
        for participant in db.query(Participant).filter_by(meeting_id=meeting.id):
            participant.joined_at = utcnow() - timedelta(hours=12)
        db.commit()

    with SessionLocal() as db:
        assert reconcile_stale_live_meetings(db) == 1

    with SessionLocal() as db:
        stale_row = db.query(Meeting).filter_by(meeting_code=stale["meeting_code"]).one()
        fresh_row = db.query(Meeting).filter_by(meeting_code=fresh["meeting_code"]).one()
        assert stale_row.status == "ended"
        assert fresh_row.status == "live"
        open_rows = (
            db.query(Participant)
            .filter_by(meeting_id=stale_row.id, left_at=None)
            .count()
        )
        assert open_rows == 0

    # The dashboard no longer offers it as live/upcoming.
    upcoming = host.get("/api/meetings/upcoming").json()
    assert stale["meeting_code"] not in {m["meeting_code"] for m in upcoming}
