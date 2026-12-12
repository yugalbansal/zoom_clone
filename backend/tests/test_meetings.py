from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app


def test_create_instant_meeting(demo_client):
    response = demo_client.post("/api/meetings/instant", json={})
    assert response.status_code == 201
    body = response.json()
    assert len(body["meeting_code"]) == 11
    assert body["meeting_code"].isdigit()
    # Zoom-style grouping: 123 4567 8901
    assert body["formatted_code"] == (
        f"{body['meeting_code'][:3]} {body['meeting_code'][3:7]} {body['meeting_code'][7:]}"
    )
    assert body["type"] == "instant"
    assert body["status"] == "live"
    assert body["is_host"] is True


def test_instant_meeting_codes_are_unique(demo_client):
    codes = {
        demo_client.post("/api/meetings/instant", json={}).json()["meeting_code"]
        for _ in range(10)
    }
    assert len(codes) == 10


def test_schedule_meeting_appears_in_upcoming(demo_client):
    start = datetime.now(timezone.utc) + timedelta(days=2)
    response = demo_client.post(
        "/api/meetings/schedule",
        json={
            "title": "Planning session",
            "description": "Roadmap for the quarter",
            "start_time": start.isoformat(),
            "duration_minutes": 45,
        },
    )
    assert response.status_code == 201
    code = response.json()["meeting_code"]

    upcoming = demo_client.get("/api/meetings/upcoming").json()
    assert code in [meeting["meeting_code"] for meeting in upcoming]
    # Seeded upcoming meetings are present too.
    assert len(upcoming) >= 3


def test_schedule_rejects_past_start_time(demo_client):
    start = datetime.now(timezone.utc) - timedelta(hours=1)
    response = demo_client.post(
        "/api/meetings/schedule",
        json={"title": "Too late", "start_time": start.isoformat(), "duration_minutes": 30},
    )
    assert response.status_code == 400
    assert "future" in response.json()["detail"]


def test_join_unknown_meeting_returns_clear_404(demo_client):
    response = demo_client.post(
        "/api/meetings/00000000000/join", json={"display_name": "Guest"}
    )
    assert response.status_code == 404
    assert "not found" in response.json()["detail"].lower()


def test_join_rejects_malformed_code(demo_client):
    response = demo_client.post("/api/meetings/123/join", json={"display_name": "Guest"})
    assert response.status_code == 400


def test_invite_does_not_inherit_demo_host_identity(demo_client):
    meeting = demo_client.post("/api/meetings/instant", json={}).json()
    code = meeting["meeting_code"]
    path = f"/api/meetings/{code}"

    assert demo_client.post(f"{path}/invite-join", json={"display_name": "   "}).status_code == 422
    assert demo_client.get("/api/auth/me").json()["is_demo"] is True

    joined = demo_client.post(
        f"{path}/invite-join",
        json={"display_name": "Guest Reviewer", "pwd": meeting["invite_pwd"]},
    )
    assert joined.status_code == 200
    assert joined.json()["is_host"] is False
    guest = demo_client.get("/api/auth/me").json()
    assert guest["id"] != meeting["host_id"]
    assert guest["name"] == "Guest Reviewer"

    rejoined = demo_client.post(f"{path}/invite-join", json={"display_name": "Guest Reviewer"})
    assert rejoined.status_code == 200
    assert demo_client.get("/api/auth/me").json()["id"] == guest["id"]
    assert demo_client.post(f"{path}/leave").json()["status"] == "live"


def test_guest_cannot_join_before_host_starts(demo_client):
    start = datetime.now(timezone.utc) + timedelta(days=1)
    scheduled = demo_client.post(
        "/api/meetings/schedule",
        json={"title": "Upcoming review", "start_time": start.isoformat()},
    ).json()
    code = scheduled["meeting_code"]
    joined = TestClient(app).post(
        f"/api/meetings/{code}/invite-join",
        json={"display_name": "Early Guest", "passcode": scheduled["passcode"]},
    )
    assert joined.status_code == 403
    assert "wait for the host" in joined.json()["detail"].lower()
    assert code in [item["meeting_code"] for item in demo_client.get("/api/meetings/upcoming").json()]


def test_monthly_recurrence_keeps_calendar_day_and_clamps_month_end(demo_client):
    start = datetime(2027, 1, 31, 18, 30, tzinfo=timezone.utc)
    created = demo_client.post(
        "/api/meetings/schedule",
        json={
            "title": "Monthly review",
            "start_time": start.isoformat(),
            "recurrence": "monthly",
            "recurrence_count": 3,
        },
    )
    assert created.status_code == 201
    occurrences = [
        item for item in demo_client.get("/api/meetings/upcoming").json()
        if item["title"] == "Monthly review"
    ]
    assert [datetime.fromisoformat(item["start_time"]).day for item in occurrences] == [31, 28, 31]


def test_scheduled_meeting_can_be_edited_then_cancelled(demo_client):
    start = datetime.now(timezone.utc) + timedelta(days=2)
    created = demo_client.post(
        "/api/meetings/schedule",
        json={"title": "Review", "start_time": start.isoformat()},
    ).json()
    edited = demo_client.patch(
        f"/api/meetings/{created['meeting_code']}",
        json={"title": "Updated review", "start_time": (start + timedelta(days=1)).isoformat()},
    )
    assert edited.status_code == 200
    assert edited.json()["title"] == "Updated review"
    cancelled = demo_client.delete(f"/api/meetings/{created['meeting_code']}")
    assert cancelled.status_code == 200
    assert created["meeting_code"] not in [m["meeting_code"] for m in demo_client.get("/api/meetings/upcoming").json()]


def test_host_leave_is_separate_from_ending_for_everyone(demo_client):
    code = demo_client.post("/api/meetings/instant", json={}).json()["meeting_code"]

    response = demo_client.post(
        f"/api/meetings/{code}/join", json={"display_name": "Demo User"}
    )
    assert response.status_code == 200

    participants = demo_client.get(f"/api/meetings/{code}/participants").json()
    assert len(participants) == 1
    assert participants[0]["role"] == "host"

    # Joining again after a refresh must not duplicate the participant.
    demo_client.post(f"/api/meetings/{code}/join", json={"display_name": "Demo User"})
    assert len(demo_client.get(f"/api/meetings/{code}/participants").json()) == 1

    response = demo_client.post(f"/api/meetings/{code}/leave")
    assert response.json()["status"] == "live"
    assert demo_client.get(f"/api/meetings/{code}/participants").json() == []

    # Hosts can also return to end everyone explicitly from the meeting UI.
    demo_client.post(f"/api/meetings/{code}/join", json={"display_name": "Demo User"})
    ended = demo_client.post(f"/api/meetings/{code}/end")
    assert ended.status_code == 200
    assert ended.json()["status"] == "ended"
    assert demo_client.get(f"/api/meetings/{code}/participants").json() == []


def test_recent_includes_ended_and_joined_meetings(demo_client):
    recent = demo_client.get("/api/meetings/recent").json()
    titles = [meeting["title"] for meeting in recent]
    assert "Sprint planning" in titles  # hosted and ended
    assert "Frontend guild" in titles  # joined, hosted by someone else


def test_meetings_require_authentication(client):
    assert client.get("/api/meetings/upcoming").status_code == 401
    assert client.post("/api/meetings/instant", json={}).status_code == 401


def test_upcoming_is_scoped_to_current_user(demo_client):
    start = datetime.now(timezone.utc) + timedelta(days=1)
    demo_client.post(
        "/api/meetings/schedule",
        json={"title": "Demo only", "start_time": start.isoformat(), "duration_minutes": 30},
    )
    demo_client.post("/api/auth/logout")
    demo_client.post(
        "/api/auth/signup",
        json={"name": "Other", "email": "other@example.com", "password": "Password@1"},
    )
    titles = [m["title"] for m in demo_client.get("/api/meetings/upcoming").json()]
    assert "Demo only" not in titles


def test_instant_meeting_has_passcode_and_link_token(demo_client):
    meeting = demo_client.post("/api/meetings/instant", json={}).json()
    assert meeting["has_passcode"] is True
    assert len(meeting["passcode"]) == 6
    assert len(meeting["numeric_passcode"]) == 6 and meeting["numeric_passcode"].isdigit()
    assert meeting["invite_pwd"]
    # The public lookup says a passcode is needed but never reveals it.
    public = TestClient(app).get(f"/api/meetings/{meeting['meeting_code']}/invite").json()
    assert public["has_passcode"] is True and "passcode" not in public


def test_guest_joins_with_passcode_numeric_passcode_or_link_token(demo_client):
    meeting = demo_client.post("/api/meetings/instant", json={}).json()
    path = f"/api/meetings/{meeting['meeting_code']}/invite-join"
    asked = TestClient(app).post(path, json={"display_name": "No Code"})
    assert asked.status_code == 403
    assert asked.json()["detail"] == "This meeting requires a passcode"
    wrong = TestClient(app).post(path, json={"display_name": "Wrong", "passcode": "nope"})
    assert wrong.status_code == 403
    assert wrong.json()["detail"] == "Incorrect meeting passcode"
    for body in (
        {"passcode": meeting["passcode"]},
        {"passcode": meeting["numeric_passcode"]},
        {"pwd": meeting["invite_pwd"]},
    ):
        guest = TestClient(app)
        joined = guest.post(path, json={"display_name": "Guest", **body})
        assert joined.status_code == 200
        # Participants never receive the passcode or invite token;
        # only the host does, so removal cannot be bypassed with them.
        assert joined.json()["passcode"] == ""
        assert joined.json()["invite_pwd"] == ""
        token = joined.json()["access_token"]
        # Re-confirming the join from the room page needs no passcode again.
        again = guest.post(
            f"/api/meetings/{meeting['meeting_code']}/join",
            json={"display_name": "Guest"},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert again.status_code == 200


def test_host_starting_early_lets_guests_in(demo_client):
    start = datetime.now(timezone.utc) + timedelta(hours=2)
    scheduled = demo_client.post(
        "/api/meetings/schedule",
        json={"title": "Early start", "start_time": start.isoformat(), "passcode": "abc123"},
    ).json()
    code = scheduled["meeting_code"]
    assert scheduled["passcode"] == "abc123"
    assert demo_client.post(f"/api/meetings/{code}/join", json={"display_name": "Host"}).status_code == 200
    joined = TestClient(app).post(
        f"/api/meetings/{code}/invite-join", json={"display_name": "Friend", "passcode": "abc123"}
    )
    assert joined.status_code == 200
