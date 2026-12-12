"""WebSocket signaling tests: presence, chat, relay, host controls.

Each test uses separate TestClients so host and guest have different
session cookies, exactly like two browsers.
"""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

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
    """A live meeting with a host and a guest who have both REST-joined."""
    host = signup_client("Host User", "host@example.com")
    guest = signup_client("Guest User", "guest@example.com")
    meeting = host.post("/api/meetings/instant", json={}).json()
    code = meeting["meeting_code"]
    assert host.post(f"/api/meetings/{code}/join", json={"display_name": "Host User"}).status_code == 200
    assert guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"}).status_code == 200
    return host, guest, code


def connect(client: TestClient, code: str, name: str):
    return client.websocket_connect(f"/api/ws/meetings/{code}?display_name={name}")


def test_websocket_rejects_unauthenticated(client, room):
    _host, _guest, code = room
    anonymous = TestClient(app)
    with pytest.raises(WebSocketDisconnect) as exc:
        with anonymous.websocket_connect(f"/api/ws/meetings/{code}") as ws:
            ws.receive_json()
    assert exc.value.code == 4401


def test_websocket_rejects_unknown_meeting(room):
    host, _guest, _code = room
    with pytest.raises(WebSocketDisconnect) as exc:
        with connect(host, "99999999999", "Host User") as ws:
            ws.receive_json()
    assert exc.value.code == 4404


def test_presence_welcome_and_peer_joined(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        welcome = host_ws.receive_json()
        assert welcome["type"] == "welcome"
        assert welcome["role"] == "host"
        assert welcome["participants"] == []

        with connect(guest, code, "Guest User") as guest_ws:
            guest_welcome = guest_ws.receive_json()
            assert guest_welcome["role"] == "participant"
            assert [p["display_name"] for p in guest_welcome["participants"]] == ["Host User"]

            joined = host_ws.receive_json()
            assert joined["type"] == "peer-joined"
            assert joined["peer"]["display_name"] == "Guest User"
            assert joined["peer"]["peer_id"] == guest_welcome["peer_id"]

        # Guest socket closed: host is told the peer left (no ghost peers).
        left = host_ws.receive_json()
        assert left == {"type": "peer-left", "peer_id": guest_welcome["peer_id"]}


def test_chat_broadcasts_to_room_with_sender(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
            host_ws.receive_json()  # peer-joined

            guest_ws.send_json({"type": "chat", "text": "  hello room  "})
            for ws in (host_ws, guest_ws):
                message = ws.receive_json()
                assert message["type"] == "chat"
                assert message["sender_name"] == "Guest User"
                assert message["text"] == "hello room"
                assert message["sent_at"]


def test_offer_relayed_only_to_target(room):
    host, guest, code = room
    third = signup_client("Third User", "third@example.com")
    third.post(f"/api/meetings/{code}/join", json={"display_name": "Third User"})
    with connect(host, code, "Host User") as host_ws:
        host_welcome = host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_welcome = guest_ws.receive_json()
            host_ws.receive_json()
            with connect(third, code, "Third User") as third_ws:
                third_ws.receive_json()
                host_ws.receive_json()  # peer-joined third
                guest_ws.receive_json()  # peer-joined third

                host_ws.send_json(
                    {
                        "type": "offer",
                        "to": guest_welcome["peer_id"],
                        "sdp": {"type": "offer", "sdp": "fake-sdp"},
                    }
                )
                offer = guest_ws.receive_json()
                assert offer["type"] == "offer"
                assert offer["from"] == host_welcome["peer_id"]
                assert offer["sdp"]["sdp"] == "fake-sdp"

                # Third peer must not receive the offer: the next thing it
                # sees is a chat message sent afterwards, not the offer.
                host_ws.send_json({"type": "chat", "text": "after offer"})
                assert third_ws.receive_json()["type"] == "chat"


def test_malformed_message_gets_error_not_crash(room):
    host, _guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        host_ws.send_json({"type": "chat", "text": "x" * 501})
        assert host_ws.receive_json()["type"] == "error"
        host_ws.send_json({"type": "nonsense"})
        assert host_ws.receive_json()["type"] == "error"
        # Socket still usable afterwards.
        host_ws.send_json({"type": "chat", "text": "still here"})
        assert host_ws.receive_json()["text"] == "still here"


def test_non_host_cannot_mute_all_or_remove(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_welcome = host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
            host_ws.receive_json()

            guest_ws.send_json({"type": "mute-all"})
            assert guest_ws.receive_json()["message"] == "Only the host can do that"

            guest_ws.send_json(
                {"type": "remove-participant", "peer_id": host_welcome["peer_id"]}
            )
            assert guest_ws.receive_json()["message"] == "Only the host can do that"


def test_host_mute_all_reaches_guest(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
            host_ws.receive_json()

            host_ws.send_json({"type": "mute-all"})
            message = guest_ws.receive_json()
            assert message == {"type": "mute-all", "from_name": "Host User"}


def test_host_remove_disconnects_guest(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_welcome = guest_ws.receive_json()
            host_ws.receive_json()

            host_ws.send_json(
                {"type": "remove-participant", "peer_id": guest_welcome["peer_id"]}
            )
            removed = guest_ws.receive_json()
            assert removed["type"] == "removed"
            assert "removed from the meeting" in removed["message"]
            with pytest.raises(WebSocketDisconnect) as exc:
                guest_ws.receive_json()
            assert exc.value.code == 4410

            # Host sees the removal and the departure.
            assert host_ws.receive_json()["type"] == "participant-removed"
            assert host_ws.receive_json()["type"] == "peer-left"
