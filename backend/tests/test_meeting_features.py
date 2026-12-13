"""Captions, whiteboard, permissions, rename, breakout rooms, notes,
feedback and Bearer-token sessions."""

from fastapi.testclient import TestClient

from app.main import app
from tests.test_signaling import connect, receive_until, room, signup_client  # noqa: F401


def pair(host_ws, guest_ws):
    host_welcome = receive_until(host_ws, "welcome")
    guest_welcome = receive_until(guest_ws, "welcome")
    # Presence noise (peer-joined) lands on whichever socket was
    # already in the room, and join order is not deterministic. A
    # sync chat flushes it from both queues: everything queued
    # before the chat echo is join noise.
    host_ws.send_json({"type": "chat", "text": "sync"})
    receive_until(host_ws, "chat")
    receive_until(guest_ws, "chat")
    return host_welcome, guest_welcome


def test_bearer_token_session_without_cookie(client):
    response = client.post("/api/auth/demo")
    token = response.json()["access_token"]
    assert token
    cookieless = TestClient(app)
    me = cookieless.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["is_demo"] is True
    assert me.json()["access_token"] is None  # never echoed outside sign-in


def test_websocket_accepts_ticket_query(room):
    host, _guest, code = room
    ticket = host.post("/api/auth/ws-ticket").json()["ticket"]
    cookieless = TestClient(app)
    with cookieless.websocket_connect(f"/api/ws/meetings/{code}?display_name=Host&ticket={ticket}") as ws:
        welcome = ws.receive_json()
        assert welcome["type"] == "welcome"
        assert welcome["role"] == "host"
        assert welcome["permissions"]["captions"] is True
        assert welcome["whiteboard"] == []


def test_captions_reach_others_but_not_sender(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(guest, code, "Guest User") as guest_ws:
        pair(host_ws, guest_ws)
        guest_ws.send_json({"type": "caption", "text": "hello everyone", "final": True})
        caption = host_ws.receive_json()
        assert caption["type"] == "caption"
        assert caption["display_name"] == "Guest User"
        assert caption["text"] == "hello everyone"
        assert caption["final"] is True


def test_whiteboard_strokes_are_shared_and_kept_for_late_joiners(room):
    host, guest, code = room
    stroke = {"color": "#ff0000", "width": 3, "points": [[0.1, 0.1], [0.5, 0.5]]}
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        host_ws.send_json({"type": "whiteboard-stroke", "stroke": stroke})
        with connect(guest, code, "Guest User") as guest_ws:
            welcome = guest_ws.receive_json()
            assert welcome["whiteboard"][0]["points"] == stroke["points"]
        host_ws.send_json({"type": "whiteboard-stroke", "stroke": {**stroke, "points": [[2, 2]]}})
        messages = [host_ws.receive_json() for _ in range(3)]
        assert messages[-1]["type"] == "error"


def test_host_permissions_block_rename_and_unmute(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(guest, code, "Guest User") as guest_ws:
        _hw, guest_welcome = pair(host_ws, guest_ws)
        guest_ws.send_json({"type": "permissions", "permissions": {"rename_self": False}})
        assert guest_ws.receive_json()["message"] == "Only the host can do that"

        host_ws.send_json({"type": "permissions", "permissions": {"rename_self": False, "unmute_self": False}})
        assert guest_ws.receive_json()["permissions"]["rename_self"] is False
        host_ws.receive_json()

        guest_ws.send_json({"type": "rename", "name": "New Name"})
        assert "disabled renaming" in guest_ws.receive_json()["message"]

        host_ws.send_json({"type": "mute-participant", "peer_id": guest_welcome["peer_id"]})
        muted = guest_ws.receive_json()
        assert muted["type"] == "force-mute"
        assert muted["message"] == "Host User muted you"
        host_ws.receive_json()  # media-state broadcast about the guest
        guest_ws.send_json({"type": "media-state", "muted": False, "video_off": False})
        assert guest_ws.receive_json()["type"] == "force-mute"

        host_ws.send_json({"type": "rename", "peer_id": guest_welcome["peer_id"], "name": "Renamed"})
        renamed = guest_ws.receive_json()
        assert renamed == {"type": "peer-renamed", "peer_id": guest_welcome["peer_id"], "display_name": "Renamed"}


def test_one_sharer_at_a_time(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(guest, code, "Guest User") as guest_ws:
        host_welcome, guest_welcome = pair(host_ws, guest_ws)
        host_ws.send_json({"type": "share-state", "enabled": True})
        assert guest_ws.receive_json()["peer_id"] == host_welcome["peer_id"]
        host_ws.receive_json()
        guest_ws.send_json({"type": "share-state", "enabled": True})
        assert guest_ws.receive_json()["type"] == "share-denied"


def test_breakout_rooms_assign_and_scope_chat(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(guest, code, "Guest User") as guest_ws:
        _hw, guest_welcome = pair(host_ws, guest_ws)
        host_ws.send_json(
            {"type": "breakout-open", "rooms": ["Room 1"], "assignments": {guest_welcome["peer_id"]: 1}, "options": {"auto_move": True}}
        )
        update = receive_until(guest_ws, "breakouts")
        assert update["groups"][guest_welcome["peer_id"]] == 1
        receive_until(host_ws, "breakouts")

        # Chat in the main session does not reach the breakout room.
        host_ws.send_json({"type": "chat", "text": "main only"})
        assert receive_until(host_ws, "chat")["text"] == "main only"
        host_ws.send_json({"type": "breakout-broadcast", "text": "5 minutes left"})
        assert receive_until(guest_ws, "breakout-message") == {"type": "breakout-message", "from_name": "Host User", "text": "5 minutes left"}

        guest_ws.send_json({"type": "breakout-join", "group": 0})
        assert receive_until(guest_ws, "breakouts")["groups"][guest_welcome["peer_id"]] == 0


def test_notes_and_feedback_persist(room):
    host, guest, code = room
    stranger = signup_client("Stranger", "stranger@example.com")
    saved = host.put(f"/api/meetings/{code}/notes", json={"content": "Action items", "transcript": "Host: hi"})
    assert saved.status_code == 200
    assert host.get(f"/api/meetings/{code}/notes").json()["content"] == "Action items"
    assert host.get("/api/meetings/notes").json()[0]["meeting_code"] == code
    assert guest.get(f"/api/meetings/{code}/notes").json()["content"] == ""
    assert stranger.get(f"/api/meetings/{code}/notes").status_code == 403

    assert guest.post(f"/api/meetings/{code}/feedback", json={"rating": "good"}).status_code == 201
    assert guest.post(f"/api/meetings/{code}/feedback", json={"rating": "meh"}).status_code == 422
