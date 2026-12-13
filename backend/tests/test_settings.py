"""User settings: validation, persistence, defaults on create, and
the host policies the server enforces from them."""

from datetime import timedelta

from fastapi.testclient import TestClient

from app.main import app
from app.models.user import utcnow


def signup_client(name: str, email: str) -> TestClient:
    client = TestClient(app)
    response = client.post(
        "/api/auth/signup",
        json={"name": name, "email": email, "password": "Password@123"},
    )
    assert response.status_code == 201, response.text
    return client


def put_settings(client: TestClient, **changes):
    response = client.put("/api/users/me/settings", json={"settings": changes})
    assert response.status_code == 200, response.text
    return response.json()["settings"]


def test_settings_defaults_and_persistence(client):
    account = signup_client("Set User", "settings@example.com")
    defaults = account.get("/api/users/me/settings").json()["settings"]
    assert defaults["waiting_room_default"] is False
    assert defaults["reactions_display"] == "full"
    assert defaults["scheduler_default_duration"] == 30

    updated = put_settings(account, waiting_room_default=True, data_saver=True)
    assert updated["waiting_room_default"] is True
    again = account.get("/api/users/me/settings").json()["settings"]
    assert again["waiting_room_default"] is True
    assert again["data_saver"] is True


def test_settings_validation_rejects_bad_values(client):
    account = signup_client("Set User", "settings2@example.com")
    assert account.put("/api/users/me/settings", json={"settings": {"nope": True}}).status_code == 422
    assert account.put("/api/users/me/settings", json={"settings": {"data_saver": "yes"}}).status_code == 422
    assert account.put("/api/users/me/settings", json={"settings": {"chat_with": "nobody"}}).status_code == 422
    assert account.put("/api/users/me/settings", json={"settings": {"scheduler_default_duration": 2}}).status_code == 422
    assert account.put("/api/users/me/settings", json={"settings": {"reactions_selected": ["🚀"]}}).status_code == 422


def test_instant_meeting_applies_host_defaults(client):
    host = signup_client("Host User", "host-settings@example.com")
    put_settings(
        host,
        waiting_room_default=True,
        mute_on_entry_default=True,
        passcode_default=False,
        chat_default=False,
    )
    meeting = host.post("/api/meetings/instant", json={}).json()
    assert meeting["waiting_room"] is True
    assert meeting["mute_on_entry"] is True
    assert meeting["has_passcode"] is False
    assert meeting["chat_enabled"] is False


def test_schedule_falls_back_to_host_defaults(client):
    host = signup_client("Host User", "host-settings2@example.com")
    put_settings(host, waiting_room_default=True, scheduler_default_duration=45)
    meeting = host.post(
        "/api/meetings/schedule",
        json={
            "title": "Defaults",
            "start_time": (utcnow() + timedelta(hours=3)).isoformat(),
        },
    ).json()
    assert meeting["waiting_room"] is True
    assert meeting["duration_minutes"] == 45


def test_embed_passcode_off_hides_invite_token(client):
    host = signup_client("Host User", "host-settings3@example.com")
    meeting = host.post("/api/meetings/instant", json={}).json()
    assert meeting["invite_pwd"]
    put_settings(host, embed_passcode_in_link=False)
    detail = host.get(f"/api/meetings/{meeting['meeting_code']}").json()
    assert detail["invite_pwd"] == ""
    assert detail["passcode"]  # the host still sees the passcode itself


def test_authenticated_only_join_refuses_guests(client):
    host = signup_client("Host User", "host-settings4@example.com")
    put_settings(host, authenticated_only_join=True)
    meeting = host.post("/api/meetings/instant", json={}).json()
    code = meeting["meeting_code"]

    guest = TestClient(app)
    response = guest.post(
        f"/api/meetings/{code}/invite-join",
        json={"display_name": "Guest", "pwd": meeting["invite_pwd"]},
    )
    assert response.status_code == 403
    assert "signed-in" in response.text

    member = signup_client("Member User", "member-settings@example.com")
    joined = member.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Member", "passcode": meeting["passcode"]},
    )
    assert joined.status_code == 200


def test_feedback_survey_off_blocks_feedback(client):
    host = signup_client("Host User", "host-settings5@example.com")
    put_settings(host, feedback_survey=False)
    meeting = host.post("/api/meetings/instant", json={}).json()
    code = meeting["meeting_code"]
    assert host.post(f"/api/meetings/{code}/join", json={"display_name": "Host"}).status_code == 200
    response = host.post(f"/api/meetings/{code}/feedback", json={"rating": "good", "comment": ""})
    assert response.status_code == 403


def test_data_endpoints(client):
    account = signup_client("Data User", "data@example.com")
    summary = account.get("/api/users/me/data-summary")
    assert summary.status_code == 200
    assert summary.json()["notes"] == 0
    exported = account.get("/api/users/me/export")
    assert exported.status_code == 200
    assert exported.json()["profile"]["email"] == "data@example.com"
    deleted = account.delete("/api/users/me/notes")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] == 0
