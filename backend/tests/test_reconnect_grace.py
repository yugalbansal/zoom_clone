"""Reconnect grace: a dropped participant may rejoin a locked meeting
for a short window; a deliberate Leave or a removal may not."""

import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.main import app
from app.services import signaling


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
    host = signup_client("Host User", "host-grace@example.com")
    guest = signup_client("Guest User", "guest-grace@example.com")
    meeting = host.post("/api/meetings/instant", json={}).json()
    code = meeting["meeting_code"]
    assert host.patch(f"/api/meetings/{code}", json={"passcode_enabled": False}).status_code == 200
    for account, name in ((host, "Host User"), (guest, "Guest User")):
        assert account.post(f"/api/meetings/{code}/join", json={"display_name": name}).status_code == 200
    return host, guest, code


def connect(client: TestClient, code: str, name: str):
    return client.websocket_connect(f"/api/ws/meetings/{code}?display_name={name}")


def drain_until(ws, message_type: str) -> dict:
    for _ in range(40):
        message = ws.receive_json()
        if message["type"] == message_type:
            return message
    raise AssertionError(f"never received {message_type}")


def _lock(host_ws, host, code):
    # The lock broadcast excludes the sender; confirm via REST instead.
    host_ws.send_json({"type": "lock-meeting", "enabled": True})
    assert host.get(f"/api/meetings/{code}").json()["locked"] is True


def test_dropped_participant_rejoins_locked_meeting(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
        # The guest's socket closed without a REST leave: a drop.
        drain_until(host_ws, "peer-left")
        _lock(host_ws, host, code)

        # REST rejoin inside the grace window succeeds despite the lock.
        rejoined = guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"})
        assert rejoined.status_code == 200
        assert rejoined.json()["is_waiting"] is False
        with connect(guest, code, "Guest User") as guest2_ws:
            assert guest2_ws.receive_json()["admission"] == "admitted"


def test_socket_only_reconnect_reopens_row(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
        drain_until(host_ws, "peer-left")
        _lock(host_ws, host, code)

        # No REST join at all: the socket retry reopens the closed row.
        with connect(guest, code, "Guest User") as guest2_ws:
            welcome = guest2_ws.receive_json()
            assert welcome["admission"] == "admitted"


def test_deliberate_leave_gets_no_grace(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
            assert guest.post(f"/api/meetings/{code}/leave").status_code == 200
        drain_until(host_ws, "peer-left")
        _lock(host_ws, host, code)

        rejoined = guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"})
        assert rejoined.status_code == 423
        with pytest.raises(WebSocketDisconnect) as exc:
            with connect(guest, code, "Guest User") as guest2_ws:
                guest2_ws.receive_json()
        assert exc.value.code == 4403


def test_grace_expires(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
        drain_until(host_ws, "peer-left")
        _lock(host_ws, host, code)

        # Backdate the drop past the 120-second window.
        for key in list(signaling.registry._drops):
            signaling.registry._drops[key] = time.monotonic() - 121
        rejoined = guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"})
        assert rejoined.status_code == 423


def test_removed_participant_gets_no_grace(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        host_ws.send_json({"type": "remove-participant", "peer_id": guest_welcome["peer_id"]})
        drain_until(guest_ws, "removed")
    rejoined = guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"})
    assert rejoined.status_code == 403


def test_passcode_rotation_blocks_grace_reopen(room):
    host, guest, code = room
    third = signup_client("Third User", "third-grace@example.com")
    assert third.post(f"/api/meetings/{code}/join", json={"display_name": "Third User"}).status_code == 200
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
        drain_until(host_ws, "peer-left")
        # Removing someone else rotates the passcode, so the dropped
        # guest's verified-passcode fingerprint is stale.
        with connect(third, code, "Third User") as third_ws:
            third_welcome = third_ws.receive_json()
            host_ws.send_json({"type": "remove-participant", "peer_id": third_welcome["peer_id"]})
            drain_until(third_ws, "removed")
        _lock(host_ws, host, code)

        with pytest.raises(WebSocketDisconnect) as exc:
            with connect(guest, code, "Guest User") as guest2_ws:
                guest2_ws.receive_json()
        assert exc.value.code == 4403
        # REST join without the new passcode is refused too...
        refused = guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"})
        assert refused.status_code != 200
        # ...but with the current passcode the grace still beats the lock.
        detail = host.get(f"/api/meetings/{code}").json()
        rejoined = guest.post(
            f"/api/meetings/{code}/join",
            json={"display_name": "Guest User", "passcode": detail["passcode"]},
        )
        assert rejoined.status_code == 200
