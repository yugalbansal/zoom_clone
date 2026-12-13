"""WebSocket signaling tests: presence, chat, relay, host controls.

Each test uses separate TestClients so host and guest have different
session cookies, exactly like two browsers.
"""

from datetime import datetime, timedelta, timezone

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
    # Signaling tests are about the socket, not admission: drop the
    # passcode instant meetings get by default (covered in test_meetings).
    assert host.patch(f"/api/meetings/{code}", json={"passcode_enabled": False}).status_code == 200
    assert host.post(f"/api/meetings/{code}/join", json={"display_name": "Host User"}).status_code == 200
    assert guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"}).status_code == 200
    return host, guest, code


def connect(client: TestClient, code: str, name: str):
    return client.websocket_connect(f"/api/ws/meetings/{code}?display_name={name}")


def receive_until(ws, *types: str, limit: int = 20):
    """Read until a message of one of ``types`` arrives.

    Join order between two sockets is not deterministic under load:
    a peer-joined (or a late welcome) can interleave with the message
    a test is waiting for. Tests that care about a specific message
    drain presence noise instead of assuming exact sequencing.
    """
    for _ in range(limit):
        message = ws.receive_json()
        if message.get("type") in types:
            return message
    raise AssertionError(f"no message of type {types} within {limit} frames")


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


def test_websocket_cannot_bypass_rest_join_and_passcode(room):
    host, guest, _code = room
    start = datetime.now(timezone.utc) + timedelta(days=1)
    scheduled = host.post(
        "/api/meetings/schedule",
        json={"title": "Protected", "start_time": start.isoformat(), "passcode": "secret1"},
    ).json()
    with pytest.raises(WebSocketDisconnect) as exc:
        with connect(guest, scheduled["meeting_code"], "Guest User") as ws:
            ws.receive_json()
    assert exc.value.code == 4403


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


def test_host_can_disable_chat_and_server_rejects_messages(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
            host_ws.receive_json()
            host_ws.send_json({"type": "chat-permission", "enabled": False})
            assert guest_ws.receive_json() == {"type": "chat-enabled", "enabled": False}
            guest_ws.send_json({"type": "chat", "text": "should be blocked"})
            assert "turned off" in guest_ws.receive_json()["message"]


def test_host_lock_is_persisted_and_blocks_new_rest_join(room):
    host, guest, code = room
    newcomer = signup_client("Late Guest", "late@example.com")
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        host_ws.send_json({"type": "lock-meeting", "enabled": True})
        locked = host.get(f"/api/meetings/{code}")
        assert locked.status_code == 200
        assert locked.json()["locked"] is True
        response = newcomer.post(
            f"/api/meetings/{code}/join", json={"display_name": "Late Guest"}
        )
        assert response.status_code == 423
        host_ws.send_json({"type": "lock-meeting", "enabled": False})
        assert newcomer.post(
            f"/api/meetings/{code}/join", json={"display_name": "Late Guest"}
        ).status_code == 200


def test_waiting_room_admission_is_enforced_and_broadcast(room):
    host, _guest, code = room
    late_guest = signup_client("Waiting Guest", "waiting@example.com")
    with connect(host, code, "Host User") as host_ws:
        host_welcome = host_ws.receive_json()
        host_ws.send_json({"type": "waiting-room", "enabled": True})
        joined = late_guest.post(
            f"/api/meetings/{code}/join", json={"display_name": "Waiting Guest"}
        )
        assert joined.status_code == 200
        assert joined.json()["is_waiting"] is True

        with connect(late_guest, code, "Waiting Guest") as guest_ws:
            waiting_welcome = guest_ws.receive_json()
            assert waiting_welcome["admission"] == "waiting"
            assert waiting_welcome["participants"] == []
            waiting_notice = host_ws.receive_json()
            assert waiting_notice["type"] == "peer-waiting"
            waiting_peer_id = waiting_notice["peer"]["peer_id"]

            # Anything a waiting peer sends is refused with a coded
            # error, so the client does not banner it over the waiting
            # screen (and the banner cannot outlive admission).
            guest_ws.send_json({"type": "chat", "text": "let me in"})
            refusal = guest_ws.receive_json()
            assert refusal["type"] == "error"
            assert refusal["code"] == "waiting"

            host_ws.send_json(
                {"type": "admit-participant", "peer_id": waiting_peer_id}
            )
            admitted = guest_ws.receive_json()
            assert admitted["type"] == "admitted"
            assert [p["peer_id"] for p in admitted["participants"]] == [host_welcome["peer_id"]]
            joined_notice = host_ws.receive_json()
            assert joined_notice["type"] == "peer-joined"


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

    # A removed participant cannot simply rejoin.
    rejoin = guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"})
    assert rejoin.status_code == 403
    assert "removed" in rejoin.json()["detail"]


def test_host_end_tells_everyone_the_reason(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_ws.receive_json()
        host_ws.receive_json()
        assert host.post(f"/api/meetings/{code}/end").status_code == 200
        ended = guest_ws.receive_json()
        assert ended["type"] == "meeting-ended"
        # The exit screen explains why: the host ended it, as opposed
        # to a disconnect or an idle timeout.
        assert ended["reason"] == "host-ended"
        with pytest.raises(WebSocketDisconnect) as exc:
            guest_ws.receive_json()
        assert exc.value.code == 4409


def test_waiting_room_notifies_host_with_peer(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        host_ws.send_json({"type": "waiting-room", "enabled": True})
        third = signup_client("Late User", "late@example.com")
        assert third.post(f"/api/meetings/{code}/join", json={"display_name": "Late User"}).status_code == 200
        with connect(third, code, "Late User") as late_ws:
            assert late_ws.receive_json()["admission"] == "waiting"
            notice = host_ws.receive_json()
            assert notice["type"] == "peer-waiting"
            assert notice["peer"]["display_name"] == "Late User"


def test_owner_can_make_and_withdraw_cohost(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_welcome = host_ws.receive_json()
        assert host_welcome["owner"] is True
        with connect(guest, code, "Guest User") as guest_ws:
            guest_welcome = guest_ws.receive_json()
            assert guest_welcome["owner"] is False
            host_ws.receive_json()
            guest_id = guest_welcome["peer_id"]

            host_ws.send_json({"type": "make-host", "peer_id": guest_id})
            assert host_ws.receive_json() == {"type": "role-changed", "peer_id": guest_id, "role": "host"}
            assert guest_ws.receive_json()["type"] == "role-changed"
            assert guest_ws.receive_json()["type"] == "waiting-list"

            # A co-host cannot act on the meeting's own host.
            guest_ws.send_json({"type": "remove-participant", "peer_id": host_welcome["peer_id"]})
            assert guest_ws.receive_json()["message"] == "Co-hosts cannot do that to the host"
            guest_ws.send_json({"type": "make-host", "peer_id": host_welcome["peer_id"]})
            assert guest_ws.receive_json()["message"] == "Only the host can change co-hosts"

            host_ws.send_json({"type": "revoke-host", "peer_id": guest_id})
            assert guest_ws.receive_json()["message"] == "Host User withdrew your co-host permission"
            assert guest_ws.receive_json() == {"type": "role-changed", "peer_id": guest_id, "role": "participant"}
            assert host_ws.receive_json()["role"] == "participant"

            guest_ws.send_json({"type": "mute-all"})
            assert guest_ws.receive_json()["message"] == "Only the host can do that"


def test_whiteboard_share_opens_for_everyone_and_participants_view_only(room):
    host, guest, code = room
    stroke = {"color": "#000000", "width": 3, "points": [[0.1, 0.1], [0.2, 0.2]]}
    with connect(host, code, "Host User") as host_ws:
        host_welcome = host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()
            host_ws.receive_json()

            host_ws.send_json({"type": "whiteboard-share", "enabled": True})
            opened = guest_ws.receive_json()
            assert opened["type"] == "whiteboard-share" and opened["enabled"] is True
            assert opened["peer_id"] == host_welcome["peer_id"]
            assert host_ws.receive_json()["enabled"] is True

            # Participants cannot draw until the host allows it.
            guest_ws.send_json({"type": "whiteboard-stroke", "stroke": stroke})
            assert guest_ws.receive_json()["message"] == "Only the host can draw on this whiteboard"
            # Nor close someone else's whiteboard.
            guest_ws.send_json({"type": "whiteboard-share", "enabled": False})
            assert guest_ws.receive_json()["type"] == "error"

            host_ws.send_json({"type": "permissions", "permissions": {"whiteboard": True}})
            guest_ws.receive_json()
            host_ws.receive_json()
            guest_ws.send_json({"type": "whiteboard-stroke", "stroke": stroke})
            assert host_ws.receive_json()["type"] == "whiteboard-stroke"

            # A late joiner opens straight onto the shared board.
            late = signup_client("Late User", "late-board@example.com")
            assert late.post(f"/api/meetings/{code}/join", json={"display_name": "Late User"}).status_code == 200
            with connect(late, code, "Late User") as late_ws:
                assert late_ws.receive_json()["whiteboard_open_by"] == host_welcome["peer_id"]


def test_ice_servers_requires_login_and_returns_stun(client):
    assert client.get("/api/rtc/ice-servers").status_code == 401
    user = signup_client("Ice User", "ice@example.com")
    body = user.get("/api/rtc/ice-servers").json()
    assert body["relay"] is False
    assert any("stun:" in str(server["urls"]) for server in body["ice_servers"])


def test_ice_servers_mints_coturn_rest_credentials(monkeypatch):
    from app.core.config import get_settings
    from app.routers import rtc

    settings = get_settings()
    monkeypatch.setattr(settings, "turn_urls", "turn:turn.example.com:3478")
    monkeypatch.setattr(settings, "turn_secret", "s3cret")
    servers = rtc.turn_servers(7)
    assert servers[0]["urls"] == ["turn:turn.example.com:3478"]
    assert servers[0]["username"].endswith(":7")
    assert servers[0]["credential"]
