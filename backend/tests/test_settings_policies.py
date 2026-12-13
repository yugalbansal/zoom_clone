"""Host settings policies enforced in the live room."""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.test_signaling import receive_until


def signup_client(name: str, email: str) -> TestClient:
    client = TestClient(app)
    response = client.post(
        "/api/auth/signup",
        json={"name": name, "email": email, "password": "Password@123"},
    )
    assert response.status_code == 201, response.text
    return client


def connect(client: TestClient, code: str, name: str):
    token = client.cookies.get("access_token")
    return client.websocket_connect(
        f"/api/ws/meetings/{code}?display_name={name}",
        headers={"Authorization": f"Bearer {token}"},
    )


def pair(host_ws, guest_ws):
    host_welcome = receive_until(host_ws, "welcome")
    guest_welcome = receive_until(guest_ws, "welcome")
    # Flush join-order presence noise from both queues (see
    # test_meeting_features.pair).
    host_ws.send_json({"type": "chat", "text": "sync"})
    receive_until(host_ws, "chat")
    receive_until(guest_ws, "chat")
    return host_welcome, guest_welcome


@pytest.fixture()
def policy_room(client):
    def make(**settings):
        host = signup_client("Host User", "host-policy@example.com")
        guest = signup_client("Guest User", "guest-policy@example.com")
        third = signup_client("Third User", "third-policy@example.com")
        if settings:
            response = host.put("/api/users/me/settings", json={"settings": settings})
            assert response.status_code == 200, response.text
        meeting = host.post("/api/meetings/instant", json={}).json()
        code = meeting["meeting_code"]
        assert host.patch(f"/api/meetings/{code}", json={"passcode_enabled": False}).status_code == 200
        for account, name in ((host, "Host User"), (guest, "Guest User"), (third, "Third User")):
            assert account.post(f"/api/meetings/{code}/join", json={"display_name": name}).status_code == 200
        return host, guest, third, code

    return make


def test_chat_with_host_only(policy_room):
    host, guest, third, code = policy_room(chat_with="host_only")
    with connect(host, code, "Host User") as host_ws, connect(guest, code, "Guest User") as guest_ws, connect(third, code, "Third User") as third_ws:
        pair(host_ws, guest_ws)
        third_ws.receive_json()
        host_ws.receive_json()
        guest_ws.receive_json()

        guest_ws.send_json({"type": "chat", "text": "for the host"})
        echo = guest_ws.receive_json()
        assert echo["audience"] == "host"
        host_copy = host_ws.receive_json()
        assert host_copy["text"] == "for the host"
        # The third participant receives nothing for that message; the
        # next frame they see is the host's public reply.
        host_ws.send_json({"type": "chat", "text": "public reply"})
        assert third_ws.receive_json()["text"] == "public reply"


def test_reactions_off_and_selected_set(policy_room):
    host, guest, _third, code = policy_room(reactions_enabled=False)
    with connect(host, code, "Host User") as host_ws, connect(guest, code, "Guest User") as guest_ws:
        pair(host_ws, guest_ws)
        guest_ws.send_json({"type": "reaction", "emoji": "👍"})
        assert "turned off" in guest_ws.receive_json()["message"]


def test_selected_emoji_set(policy_room):
    host, guest, _third, code = policy_room(
        reactions_emoji_set="selected", reactions_selected=["👍"]
    )
    with connect(host, code, "Host User") as host_ws, connect(guest, code, "Guest User") as guest_ws:
        pair(host_ws, guest_ws)
        guest_ws.send_json({"type": "reaction", "emoji": "🎉"})
        assert "not available" in guest_ws.receive_json()["message"]
        guest_ws.send_json({"type": "reaction", "emoji": "👍"})
        assert host_ws.receive_json()["type"] == "reaction"


def test_breakouts_disabled_by_settings(policy_room):
    host, guest, _third, code = policy_room(breakout_enabled=False)
    with connect(host, code, "Host User") as host_ws, connect(guest, code, "Guest User") as guest_ws:
        _hw, guest_welcome = pair(host_ws, guest_ws)
        host_ws.send_json(
            {
                "type": "breakout-open",
                "rooms": ["Room 1"],
                "assignments": {guest_welcome["peer_id"]: 1},
            }
        )
        assert "turned off" in host_ws.receive_json()["message"]


def test_ai_request_reaches_host(policy_room):
    host, guest, _third, code = policy_room()
    with connect(host, code, "Host User") as host_ws, connect(guest, code, "Guest User") as guest_ws:
        pair(host_ws, guest_ws)
        guest_ws.send_json({"type": "ai-request"})
        assert receive_until(guest_ws, "ai-request-sent")["type"] == "ai-request-sent"
        requested = receive_until(host_ws, "ai-requested")
        assert requested["display_name"] == "Guest User"


def test_auto_save_chat_persists(policy_room):
    host, guest, _third, code = policy_room(auto_save_chat=True)
    with connect(host, code, "Host User") as host_ws, connect(guest, code, "Guest User") as guest_ws:
        pair(host_ws, guest_ws)
        guest_ws.send_json({"type": "chat", "text": "keep this"})
        assert guest_ws.receive_json()["text"] == "keep this"
        host_ws.receive_json()
    history = guest.get(f"/api/meetings/{code}/chat-history")
    assert history.status_code == 200
    texts = [row["text"] for row in history.json()["messages"]]
    assert texts[-1] == "keep this"  # pair() sync chat may precede it
