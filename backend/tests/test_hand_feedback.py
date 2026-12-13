"""Raise-hand queue, non-verbal feedback, reactions and host hand tools."""

import pytest
from fastapi.testclient import TestClient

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
    host = signup_client("Host User", "host-hands@example.com")
    guest = signup_client("Guest User", "guest-hands@example.com")
    third = signup_client("Third User", "third-hands@example.com")
    meeting = host.post("/api/meetings/instant", json={}).json()
    code = meeting["meeting_code"]
    assert host.patch(f"/api/meetings/{code}", json={"passcode_enabled": False}).status_code == 200
    for account, name in ((host, "Host User"), (guest, "Guest User"), (third, "Third User")):
        assert account.post(f"/api/meetings/{code}/join", json={"display_name": name}).status_code == 200
    return host, guest, third, code


def connect(client: TestClient, code: str, name: str):
    return client.websocket_connect(f"/api/ws/meetings/{code}?display_name={name}")


def drain_until(ws, message_type: str) -> dict:
    for _ in range(30):
        message = ws.receive_json()
        if message["type"] == message_type:
            return message
    raise AssertionError(f"never received {message_type}")


def test_hand_queue_orders_by_raise_time(room):
    host, guest, third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws, connect(third, code, "Third User") as third_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        third_welcome = third_ws.receive_json()

        guest_ws.send_json({"type": "raise-hand", "raised": True})
        first = drain_until(host_ws, "hand-raised")
        assert first["peer_id"] == guest_welcome["peer_id"]
        assert first["hand_order"] == 1
        # The sender gets the echo too, so its own queue place reconciles.
        assert drain_until(guest_ws, "hand-raised")["hand_order"] == 1

        third_ws.send_json({"type": "raise-hand", "raised": True})
        second = drain_until(host_ws, "hand-raised")
        assert second["peer_id"] == third_welcome["peer_id"]
        assert second["hand_order"] == 2

        # Lowering and raising again goes to the back of the queue.
        guest_ws.send_json({"type": "raise-hand", "raised": False})
        drain_until(host_ws, "hand-raised")
        guest_ws.send_json({"type": "raise-hand", "raised": True})
        again = drain_until(host_ws, "hand-raised")
        assert again["hand_order"] == 3


def test_host_lowers_hand_and_participant_cannot(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()

        guest_ws.send_json({"type": "raise-hand", "raised": True})
        drain_until(host_ws, "hand-raised")

        # A participant cannot lower someone else's hand.
        guest_ws.send_json({"type": "lower-hand", "peer_id": guest_welcome["peer_id"]})
        assert drain_until(guest_ws, "error")["message"] == "Only the host can do that"

        host_ws.send_json({"type": "lower-hand", "peer_id": guest_welcome["peer_id"]})
        lowered = drain_until(guest_ws, "hand-lowered")
        assert lowered["from_name"] == "Host User"
        broadcast = drain_until(host_ws, "hand-raised")
        assert broadcast["raised"] is False
        assert broadcast["hand_order"] is None


def test_cohost_cannot_lower_owner_hand(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_welcome = host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        host_ws.send_json({"type": "make-host", "peer_id": guest_welcome["peer_id"]})
        drain_until(guest_ws, "role-changed")
        host_ws.send_json({"type": "raise-hand", "raised": True})
        drain_until(guest_ws, "hand-raised")
        guest_ws.send_json({"type": "lower-hand", "peer_id": host_welcome["peer_id"]})
        error = drain_until(guest_ws, "error")
        assert "host" in error["message"].lower()


def test_feedback_broadcasts_and_clear_feedback_resets(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()

        guest_ws.send_json({"type": "feedback", "feedback": "slow"})
        seen = drain_until(host_ws, "feedback")
        assert seen == {
            "type": "feedback",
            "peer_id": guest_welcome["peer_id"],
            "feedback": "slow",
        }
        guest_ws.send_json({"type": "raise-hand", "raised": True})
        drain_until(host_ws, "hand-raised")
        guest_ws.send_json({"type": "reaction", "emoji": "👏"})
        drain_until(host_ws, "reaction")

        host_ws.send_json({"type": "clear-feedback"})
        assert drain_until(guest_ws, "feedback-cleared")["type"] == "feedback-cleared"

        # A fresh connection sees the cleared state, not stale feedback.
        with connect(guest, code, "Guest User") as guest2_ws:
            welcome = guest2_ws.receive_json()
            assert welcome["hand_raised"] is False
            assert welcome["feedback"] is None
            host_peer = welcome["participants"][0]
            assert host_peer["feedback"] is None


def test_feedback_rejects_unknown_kind(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_ws.receive_json()
        guest_ws.send_json({"type": "feedback", "feedback": "banana"})
        assert drain_until(guest_ws, "error")["message"] == "Invalid message"
        guest_ws.send_json({"type": "reaction", "emoji": "☝️"})
        assert drain_until(guest_ws, "error")["message"] == "Invalid message"


def test_ask_unmute_grants_one_unmute_when_self_unmute_disabled(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        host_ws.send_json({"type": "permissions", "permissions": {"unmute_self": False}})
        drain_until(guest_ws, "permissions")

        guest_ws.send_json({"type": "media-state", "muted": True, "video_off": False})
        drain_until(host_ws, "media-state")
        # Self-unmute is refused while the permission is off.
        guest_ws.send_json({"type": "media-state", "muted": False, "video_off": False})
        assert drain_until(guest_ws, "force-mute")["type"] == "force-mute"

        host_ws.send_json({"type": "ask-unmute", "peer_id": guest_welcome["peer_id"]})
        assert drain_until(guest_ws, "ask-unmute")["from_name"] == "Host User"
        # The host's ask grants exactly one unmute.
        guest_ws.send_json({"type": "media-state", "muted": False, "video_off": False})
        state = drain_until(host_ws, "media-state")
        assert state["muted"] is False
        guest_ws.send_json({"type": "media-state", "muted": True, "video_off": False})
        drain_until(host_ws, "media-state")
        guest_ws.send_json({"type": "media-state", "muted": False, "video_off": False})
        assert drain_until(guest_ws, "force-mute")["type"] == "force-mute"


def test_quality_requests_relay_within_group(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_welcome = host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        # A receiver asks the sender to pause; the sender is told who.
        guest_ws.send_json({"type": "quality", "to": host_welcome["peer_id"], "level": "pause"})
        request = drain_until(host_ws, "quality")
        assert request == {"type": "quality", "from": guest_welcome["peer_id"], "level": "pause"}
        # Unknown levels are rejected by validation.
        guest_ws.send_json({"type": "quality", "to": host_welcome["peer_id"], "level": "banana"})
        assert drain_until(guest_ws, "error")["message"] == "Invalid message"
        # Unknown peers are refused.
        guest_ws.send_json({"type": "quality", "to": "nope", "level": "low"})
        assert drain_until(guest_ws, "error")["message"] == "Peer not found"


def test_hand_and_feedback_survive_reconnect(room):
    host, guest, _third, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
            guest_ws.send_json({"type": "raise-hand", "raised": True})
            drain_until(host_ws, "hand-raised")
            guest_ws.send_json({"type": "feedback", "feedback": "yes"})
            drain_until(host_ws, "feedback")
        drain_until(host_ws, "peer-left")
        # The guest reconnects (REST rejoin, then a fresh socket): the
        # raised hand, its queue place and the feedback are restored.
        assert guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"}).status_code == 200
        with connect(guest, code, "Guest User") as guest2_ws:
            welcome = guest2_ws.receive_json()
            assert welcome["hand_raised"] is True
            assert welcome["hand_order"] == 1
            assert welcome["feedback"] == "yes"
            joined = drain_until(host_ws, "peer-joined")
            assert joined["peer"]["hand_raised"] is True
            assert joined["peer"]["feedback"] == "yes"
