"""Breakout invitations, host options and the closing countdown."""

import time

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app


def signup_client(name: str, email: str) -> TestClient:
    client = TestClient(app)
    response = client.post(
        "/api/auth/signup",
        json={"name": name, "email": email, "password": "Password@123"},
    )
    assert response.status_code == 201
    return client


@pytest.fixture()
def room(client):
    host = signup_client("Host User", "host-breakout@example.com")
    guest = signup_client("Guest User", "guest-breakout@example.com")
    third = signup_client("Third User", "third-breakout@example.com")
    meeting = host.post("/api/meetings/instant", json={}).json()
    code = meeting["meeting_code"]
    assert host.patch(f"/api/meetings/{code}", json={"passcode_enabled": False}).status_code == 200
    for account, name in ((host, "Host User"), (guest, "Guest User"), (third, "Third User")):
        assert account.post(f"/api/meetings/{code}/join", json={"display_name": name}).status_code == 200
    return host, guest, third, code


def connect(client: TestClient, code: str, name: str):
    return client.websocket_connect(f"/api/ws/meetings/{code}?display_name={name}")


def drain_until(ws, message_type: str) -> dict:
    for _ in range(40):
        message = ws.receive_json()
        if message["type"] == message_type:
            return message
    raise AssertionError(f"never received {message_type}")


def test_assignments_are_invitations_until_accepted(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        host_ws.receive_json()

        # Default open: the guest is invited, not moved.
        host_ws.send_json(
            {
                "type": "breakout-open",
                "rooms": ["Room 1"],
                "assignments": {guest_welcome["peer_id"]: 1},
            }
        )
        update = drain_until(guest_ws, "breakouts")
        assert update["groups"][guest_welcome["peer_id"]] == 0
        assert update["assigned"][guest_welcome["peer_id"]] == 1
        assert update["options"]["auto_move"] is False
        drain_until(host_ws, "breakouts")

        # Accepting the invitation moves the guest; the host is told.
        guest_ws.send_json({"type": "breakout-join", "group": 1})
        joined = drain_until(host_ws, "peer-joined")
        assert joined["peer"]["group"] == 1
        update = drain_until(guest_ws, "breakouts")
        assert update["groups"][guest_welcome["peer_id"]] == 1
        drain_until(host_ws, "breakouts")

        # Returning to main is allowed by default.
        guest_ws.send_json({"type": "breakout-join", "group": 0})
        update = drain_until(guest_ws, "breakouts")
        assert update["groups"][guest_welcome["peer_id"]] == 0


def test_join_enforces_assignment_and_options(room):
    host, guest, third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws, connect(third, code, "Third User") as third_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        third_welcome = third_ws.receive_json()
        host_ws.send_json(
            {
                "type": "breakout-open",
                "rooms": ["Room 1", "Room 2"],
                "assignments": {guest_welcome["peer_id"]: 1},
                "options": {"allow_return": False},
            }
        )
        drain_until(guest_ws, "breakouts")
        drain_until(third_ws, "breakouts")
        drain_until(host_ws, "breakouts")

        # An unassigned participant cannot wander into a room.
        third_ws.send_json({"type": "breakout-join", "group": 2})
        assert "assigned" in drain_until(third_ws, "error")["message"]
        # Nor can the guest join a room they were not assigned to.
        guest_ws.send_json({"type": "breakout-join", "group": 2})
        assert "assigned" in drain_until(guest_ws, "error")["message"]

        guest_ws.send_json({"type": "breakout-join", "group": 1})
        drain_until(guest_ws, "breakouts")
        # allow_return is off: the guest is stuck until the host acts.
        guest_ws.send_json({"type": "breakout-join", "group": 0})
        assert "main session" in drain_until(guest_ws, "error")["message"]

        # The host can still move them back (Move to main session).
        host_ws.send_json(
            {"type": "breakout-assign", "peer_id": guest_welcome["peer_id"], "group": 0}
        )
        update = drain_until(guest_ws, "breakouts")
        assert update["groups"][guest_welcome["peer_id"]] == 0
        assert update["assigned"][guest_welcome["peer_id"]] is None
        assert third_welcome["peer_id"]  # fixture sanity


def test_allow_choose_lets_participants_pick_a_room(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        host_ws.send_json(
            {
                "type": "breakout-open",
                "rooms": ["Room 1", "Room 2"],
                "assignments": {},
                "options": {"allow_choose": True},
            }
        )
        drain_until(guest_ws, "breakouts")
        guest_ws.send_json({"type": "breakout-join", "group": 2})
        update = drain_until(guest_ws, "breakouts")
        assert update["groups"][guest_welcome["peer_id"]] == 2
        assert update["assigned"][guest_welcome["peer_id"]] == 2


def test_move_to_sends_a_fresh_invitation(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        host_ws.send_json(
            {
                "type": "breakout-open",
                "rooms": ["Room 1", "Room 2"],
                "assignments": {guest_welcome["peer_id"]: 1},
            }
        )
        drain_until(guest_ws, "breakouts")
        guest_ws.send_json({"type": "breakout-join", "group": 1})
        drain_until(guest_ws, "breakouts")

        # Move-to Room 2: the guest stays in Room 1 until they accept.
        host_ws.send_json(
            {"type": "breakout-assign", "peer_id": guest_welcome["peer_id"], "group": 2}
        )
        update = drain_until(guest_ws, "breakouts")
        assert update["groups"][guest_welcome["peer_id"]] == 1
        assert update["assigned"][guest_welcome["peer_id"]] == 2
        guest_ws.send_json({"type": "breakout-join", "group": 2})
        update = drain_until(guest_ws, "breakouts")
        assert update["groups"][guest_welcome["peer_id"]] == 2


def test_close_counts_down_then_returns_everyone(room):
    host, guest, _third, code = room
    settings = get_settings()
    original = settings.breakout_close_seconds
    settings.breakout_close_seconds = 0.3
    try:
        with connect(host, code, "Host User") as host_ws, connect(
            guest, code, "Guest User"
        ) as guest_ws:
            host_ws.receive_json()
            guest_welcome = guest_ws.receive_json()
            host_ws.send_json(
                {
                    "type": "breakout-open",
                    "rooms": ["Room 1"],
                    "assignments": {guest_welcome["peer_id"]: 1},
                    "options": {"auto_move": True, "allow_return": False},
                }
            )
            drain_until(guest_ws, "breakouts")

            host_ws.send_json({"type": "breakout-close"})
            closing = drain_until(guest_ws, "breakout-closing")
            assert closing["ends_at"] > time.time()
            drain_until(guest_ws, "breakouts")

            # During the countdown a participant may leave early even
            # though allow_return is off.
            guest_ws.send_json({"type": "breakout-join", "group": 0})
            update = drain_until(guest_ws, "breakouts")
            assert update["groups"][guest_welcome["peer_id"]] == 0

            # After the countdown the rooms are gone for everyone.
            time.sleep(0.5)
            final = drain_until(host_ws, "breakouts")
            while final["rooms"]:
                final = drain_until(host_ws, "breakouts")
            assert final["closing_ends_at"] is None
    finally:
        settings.breakout_close_seconds = original


def test_second_close_during_countdown_is_immediate(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        host_ws.send_json(
            {
                "type": "breakout-open",
                "rooms": ["Room 1"],
                "assignments": {guest_welcome["peer_id"]: 1},
                "options": {"auto_move": True},
            }
        )
        drain_until(guest_ws, "breakouts")
        host_ws.send_json({"type": "breakout-close"})
        drain_until(guest_ws, "breakout-closing")
        host_ws.send_json({"type": "breakout-close"})
        update = drain_until(guest_ws, "breakouts")
        while update["rooms"]:
            update = drain_until(guest_ws, "breakouts")
        assert update["groups"][guest_welcome["peer_id"]] == 0


def test_invitation_survives_reconnect(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_welcome = guest_ws.receive_json()
            host_ws.send_json(
                {
                    "type": "breakout-open",
                    "rooms": ["Room 1"],
                    "assignments": {guest_welcome["peer_id"]: 1},
                }
            )
            drain_until(guest_ws, "breakouts")
        assert guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"}).status_code == 200
        with connect(guest, code, "Guest User") as guest2_ws:
            welcome = guest2_ws.receive_json()
            assert welcome["assigned_group"] == 1
            assert welcome["breakouts"] == ["Room 1"]
