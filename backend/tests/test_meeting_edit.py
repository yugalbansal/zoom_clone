"""Editing a scheduled meeting: the host can change title, time and
options before it starts; everyone else is refused, and ended or
deleted meetings cannot be edited."""

from datetime import timedelta

from fastapi.testclient import TestClient

from app.main import app
from app.models.user import utcnow


def signup_client(email: str) -> TestClient:
    client = TestClient(app)
    response = client.post(
        "/api/auth/signup",
        json={"name": email.split("@")[0].title(), "email": email, "password": "Password123"},
    )
    assert response.status_code == 201, response.text
    return client


def _schedule(client):
    response = client.post(
        "/api/meetings/schedule",
        json={
            "title": "Original title",
            "start_time": (utcnow() + timedelta(hours=2)).isoformat(),
            "duration_minutes": 30,
            "passcode_enabled": False,
            "waiting_room": False,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_host_edits_scheduled_meeting(client):
    host = signup_client("editor@x.io")
    meeting = _schedule(host)
    code = meeting["meeting_code"]
    new_start = utcnow() + timedelta(hours=5, minutes=37)

    response = host.patch(
        f"/api/meetings/{code}",
        json={
            "title": "Moved sync",
            "start_time": new_start.isoformat(),
            "duration_minutes": 47,
            "waiting_room": True,
        },
    )
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["title"] == "Moved sync"
    assert updated["duration_minutes"] == 47
    assert updated["waiting_room"] is True
    assert updated["start_time"].startswith(new_start.strftime("%Y-%m-%dT%H:%M"))

    upcoming = host.get("/api/meetings/upcoming").json()
    listed = [m for m in upcoming if m["meeting_code"] == code]
    assert listed and listed[0]["title"] == "Moved sync"


def test_non_host_cannot_edit(client):
    host = signup_client("owner@x.io")
    other = signup_client("outsider@x.io")
    code = _schedule(host)["meeting_code"]

    response = other.patch(f"/api/meetings/{code}", json={"title": "Hijacked"})
    assert response.status_code == 403, response.text
    assert host.get(f"/api/meetings/{code}").json()["title"] == "Original title"


def test_ended_and_deleted_meetings_cannot_be_edited(client):
    host = signup_client("ender@x.io")
    code = _schedule(host)["meeting_code"]
    assert host.post(f"/api/meetings/{code}/join", json={"display_name": "Host"}).status_code == 200
    assert host.post(f"/api/meetings/{code}/end").status_code == 200

    response = host.patch(f"/api/meetings/{code}", json={"title": "Too late"})
    assert response.status_code == 400, response.text

    code2 = _schedule(host)["meeting_code"]
    assert host.delete(f"/api/meetings/{code2}").status_code == 200
    response = host.patch(f"/api/meetings/{code2}", json={"title": "Ghost"})
    assert response.status_code == 404, response.text


def test_edit_rejects_past_start_time(client):
    host = signup_client("timer@x.io")
    code = _schedule(host)["meeting_code"]
    response = host.patch(
        f"/api/meetings/{code}",
        json={"start_time": (utcnow() - timedelta(hours=1)).isoformat()},
    )
    assert response.status_code == 400, response.text
