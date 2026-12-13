"""Heartbeat liveness, idle/single/max-duration policies, TURN usage."""

import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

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
    host = signup_client("Host User", "host-idle@example.com")
    guest = signup_client("Guest User", "guest-idle@example.com")
    meeting = host.post("/api/meetings/instant", json={}).json()
    code = meeting["meeting_code"]
    assert host.patch(f"/api/meetings/{code}", json={"passcode_enabled": False}).status_code == 200
    for account, name in ((host, "Host User"), (guest, "Guest User")):
        assert account.post(f"/api/meetings/{code}/join", json={"display_name": name}).status_code == 200
    return host, guest, code


def connect(client: TestClient, code: str, name: str):
    return client.websocket_connect(f"/api/ws/meetings/{code}?display_name={name}")


def drain_until(ws, message_type: str) -> dict:
    for _ in range(60):
        message = ws.receive_json()
        if message["type"] == message_type:
            return message
    raise AssertionError(f"never received {message_type}")


@pytest.fixture()
def fast_timers():
    settings = get_settings()
    original = {
        key: getattr(settings, key)
        for key in (
            "ws_ping_seconds",
            "ws_silence_seconds",
            "idle_warn_seconds",
            "idle_countdown_seconds",
            "single_participant_seconds",
            "single_warn_seconds",
            "max_meeting_seconds",
            "max_warn_seconds",
            "idle_check_seconds",
        )
    }
    settings.idle_check_seconds = 0.05
    yield settings
    for key, value in original.items():
        setattr(settings, key, value)


def test_silent_peer_is_dropped_by_heartbeat(room, fast_timers):
    fast_timers.ws_ping_seconds = 0.1
    fast_timers.ws_silence_seconds = 0.35
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_ws.receive_json()
        # The host never answers pings. The guest (answering its own)
        # watches the host get dropped like a dead connection.
        saw_ping = False
        dropped = False
        for _ in range(100):
            message = guest_ws.receive_json()
            if message["type"] == "ping":
                saw_ping = True
                guest_ws.send_json({"type": "pong"})
            elif message["type"] == "peer-left":
                dropped = True
                break
        assert saw_ping
        assert dropped
        with pytest.raises(WebSocketDisconnect) as exc:
            for _ in range(100):
                host_ws.receive_json()
        assert exc.value.code == 4414


def test_pong_keeps_peer_alive(room, fast_timers):
    fast_timers.ws_ping_seconds = 0.15
    fast_timers.ws_silence_seconds = 2.0
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_ws.receive_json()
        # Answer several pings; the socket must stay up throughout.
        answered = 0
        deadline = time.time() + 5
        while answered < 5 and time.time() < deadline:
            message = guest_ws.receive_json()
            if message["type"] == "ping":
                guest_ws.send_json({"type": "pong"})
                answered += 1
        assert answered >= 5
        guest_ws.send_json({"type": "chat", "text": "still here"})
        # The host's queued pings get answered on the way to the chat.
        for _ in range(100):
            message = host_ws.receive_json()
            if message["type"] == "ping":
                host_ws.send_json({"type": "pong"})
            elif message["type"] == "chat":
                assert message["text"] == "still here"
                break
        else:
            raise AssertionError("host never received the chat")


def test_idle_warning_extend_then_idle_end(room, fast_timers):
    fast_timers.idle_warn_seconds = 0.5
    fast_timers.idle_countdown_seconds = 0.8
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_ws.receive_json()

        warning = drain_until(guest_ws, "idle-warning")
        assert warning["seconds"] == 0.8
        drain_until(host_ws, "idle-warning")

        # Any participant can extend; everyone sees the cancellation.
        guest_ws.send_json({"type": "idle-extend"})
        drain_until(host_ws, "idle-cancelled")
        drain_until(guest_ws, "idle-cancelled")

        # Idle again, and this time nobody extends: the meeting ends.
        drain_until(guest_ws, "idle-warning")
        ended = drain_until(guest_ws, "meeting-ended")
        assert ended["reason"] == "idle"
        with pytest.raises(WebSocketDisconnect) as exc:
            guest_ws.receive_json()
        assert exc.value.code == 4409
    assert host.get(f"/api/meetings/{code}").json()["status"] == "ended"


def test_activity_cancels_idle_countdown(room, fast_timers):
    fast_timers.idle_warn_seconds = 0.5
    fast_timers.idle_countdown_seconds = 1.5
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_ws.receive_json()
        drain_until(guest_ws, "idle-warning")
        # Ordinary activity (a chat message) cancels the countdown.
        guest_ws.send_json({"type": "chat", "text": "anyone there?"})
        drain_until(host_ws, "idle-cancelled")
        drain_until(guest_ws, "idle-cancelled")


def test_single_participant_timer(room, fast_timers):
    fast_timers.single_participant_seconds = 0.9
    fast_timers.single_warn_seconds = 0.4
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
        drain_until(host_ws, "peer-left")
        warning = drain_until(host_ws, "single-warning")
        assert warning["ends_at"] > time.time()
        ended = drain_until(host_ws, "meeting-ended")
        assert ended["reason"] == "single"


def test_single_timer_resets_when_someone_joins(room, fast_timers):
    fast_timers.single_participant_seconds = 1.2
    fast_timers.single_warn_seconds = 0.5
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
        drain_until(host_ws, "peer-left")
        drain_until(host_ws, "single-warning")
        # The guest comes back before the timer fires.
        assert guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"}).status_code == 200
        with connect(guest, code, "Guest User") as guest2_ws:
            guest2_ws.receive_json()
            drain_until(host_ws, "single-cancelled")
            # Still alive well past the original deadline.
            time.sleep(1.4)
            guest2_ws.send_json({"type": "chat", "text": "back"})
            assert drain_until(host_ws, "chat")["text"] == "back"


def test_max_duration_cap(room, fast_timers):
    fast_timers.max_meeting_seconds = 1.0
    fast_timers.max_warn_seconds = 0.4
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_ws.receive_json()
        drain_until(guest_ws, "max-warning")
        ended = drain_until(guest_ws, "meeting-ended")
        assert ended["reason"] == "max-duration"


def test_turn_usage_reports_aggregate(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_ws.receive_json()
        guest_ws.send_json({"type": "turn-usage", "bytes": 1_500_000})
        guest_ws.send_json({"type": "turn-usage", "bytes": 2_500_000})
        # A chat round-trip proves both reports were processed.
        guest_ws.send_json({"type": "chat", "text": "sync"})
        drain_until(host_ws, "chat")

    usage = host.get("/api/rtc/usage")
    assert usage.status_code == 200
    body = usage.json()
    assert body["relay_bytes"] == 4_000_000
    assert body["allowance_gb"] == 1000.0
    assert body["percent"] == 0.0


def test_turn_usage_rejects_absurd_reports(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_ws.receive_json()
        guest_ws.send_json({"type": "turn-usage", "bytes": -5})
        assert drain_until(guest_ws, "error")["message"] == "Invalid message"
        guest_ws.send_json({"type": "turn-usage", "bytes": 10**12})
        assert drain_until(guest_ws, "error")["message"] == "Invalid message"
    assert host.get("/api/rtc/usage").json()["relay_bytes"] == 0


def test_usage_endpoint_requires_account(room, client):
    host, _guest, code = room
    assert client.get("/api/rtc/usage").status_code == 401
    # A meeting guest (invite join) may not read platform usage.
    detail = host.get(f"/api/meetings/{code}").json()
    guest_client = TestClient(app)
    joined = guest_client.post(
        f"/api/meetings/{code}/invite-join",
        json={"display_name": "Walk In", "pwd": detail["invite_pwd"]},
    )
    assert joined.status_code == 200
    assert guest_client.get("/api/rtc/usage").status_code == 403
