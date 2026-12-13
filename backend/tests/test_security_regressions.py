"""Security regression tests.

Each test replays an exploit that worked against the pre-fix code
(rotating X-Forwarded-For past the login limiter, cross-site POSTs
riding the session cookie, removed users rejoining with credentials
learned in-meeting, co-hosts acting on the owner, and so on) and
asserts it now fails closed.
"""

import threading
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import jwt as pyjwt
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.core import ratelimit
from app.core.config import Settings, get_settings
from app.db.database import Base, SessionLocal
from app.db.seed import seed_if_empty
from app.main import app, validate_settings
from app.models.meeting import Meeting
from tests.test_signaling import connect, room, signup_client  # noqa: F401


def _future(days=1):
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def _drain_until(ws, wanted, limit=12):
    """Receive messages until one has the wanted type; return it."""
    for _ in range(limit):
        message = ws.receive_json()
        if message.get("type") == wanted:
            return message
    raise AssertionError(f"never received {wanted!r}")


def _passcode_meeting(host):
    """An instant meeting whose passcode the host can read."""
    meeting = host.post("/api/meetings/instant", json={}).json()
    assert meeting["passcode"]
    return meeting


# --- Rate limiting / proxy trust -------------------------------------------


def test_rotating_forwarded_for_does_not_bypass_login_limit(client):
    client.post(
        "/api/auth/signup",
        json={"name": "Victim", "email": "victim@example.com", "password": "Password@1"},
    )
    client.post("/api/auth/logout")
    for attempt in range(10):
        response = client.post(
            "/api/auth/login",
            json={"email": "victim@example.com", "password": "wrong-password"},
            headers={"X-Forwarded-For": f"203.0.113.{attempt}"},
        )
        assert response.status_code == 401
    blocked = client.post(
        "/api/auth/login",
        json={"email": "victim@example.com", "password": "wrong-password"},
        headers={"X-Forwarded-For": "198.51.100.99"},
    )
    assert blocked.status_code == 429


def test_client_ip_ignores_forwarded_for_without_trusted_proxy(monkeypatch):
    request = SimpleNamespace(
        headers={"x-forwarded-for": "203.0.113.7"},
        client=SimpleNamespace(host="192.0.2.1"),
    )
    monkeypatch.setattr(
        ratelimit, "get_settings", lambda: SimpleNamespace(trusted_proxy_count=0)
    )
    assert ratelimit._client_ip(request) == "192.0.2.1"
    # With one trusted proxy, only the entry that proxy appended counts;
    # a spoofed prefix cannot poison another address's bucket.
    request.headers["x-forwarded-for"] = "203.0.113.7, 192.0.2.1"
    monkeypatch.setattr(
        ratelimit, "get_settings", lambda: SimpleNamespace(trusted_proxy_count=1)
    )
    assert ratelimit._client_ip(request) == "192.0.2.1"


def test_meeting_creation_is_rate_limited(client):
    host = signup_client("Host User", "host-rate@example.com")
    for _ in range(30):
        assert host.post("/api/meetings/instant", json={}).status_code == 201
    assert host.post("/api/meetings/instant", json={}).status_code == 429


# --- Configuration / CSRF / headers -----------------------------------------


def test_validate_settings_rejects_weak_secret_and_wildcard_cors():
    with pytest.raises(RuntimeError):
        validate_settings(Settings(jwt_secret="short"))
    with pytest.raises(RuntimeError):
        validate_settings(Settings(jwt_secret="x" * 40, frontend_origins="*"))
    validate_settings(Settings(jwt_secret="x" * 40))


def test_cross_site_post_is_blocked_but_same_site_works(room):
    host, _guest, code = room
    evil = host.post(
        f"/api/meetings/{code}/end", headers={"Origin": "https://evil.example"}
    )
    assert evil.status_code == 403
    assert host.post(f"/api/meetings/{code}/end").status_code == 200


def test_security_headers_present(client):
    response = client.get("/api/health")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "frame-ancestors 'none'" in response.headers["content-security-policy"]


def test_oversized_body_rejected(room):
    host, _guest, code = room
    response = host.put(
        f"/api/meetings/{code}/notes",
        json={"content": "x" * 1_100_000, "transcript": ""},
    )
    assert response.status_code == 413


# --- Sessions / demo / seed --------------------------------------------------


def test_logout_revokes_bearer_token(client):
    token = client.post(
        "/api/auth/signup",
        json={"name": "Bearer", "email": "bearer@example.com", "password": "Password@1"},
    ).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/auth/me", headers=headers).status_code == 200
    client.post("/api/auth/logout", headers=headers)
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_token_without_expiry_and_ws_ticket_cannot_call_rest(room):
    host, _guest, _code = room
    forged = pyjwt.encode(
        {"sub": "1", "purpose": "session"},
        get_settings().jwt_secret,
        algorithm="HS256",
    )
    # Cookieless: the host client's own session cookie would (by
    # design) authenticate the request despite the bad Bearer token.
    cookieless = TestClient(app)
    assert (
        cookieless.get("/api/auth/me", headers={"Authorization": f"Bearer {forged}"}).status_code
        == 401
    )
    ticket = host.post("/api/auth/ws-ticket").json()["ticket"]
    assert (
        cookieless.get("/api/auth/me", headers={"Authorization": f"Bearer {ticket}"}).status_code
        == 401
    )


def test_stale_bearer_does_not_shadow_valid_cookie(client):
    client.post(
        "/api/auth/signup",
        json={"name": "Cookie", "email": "cookie@example.com", "password": "Password@1"},
    )
    response = client.get(
        "/api/auth/me", headers={"Authorization": "Bearer not-a-real-token"}
    )
    assert response.status_code == 200


def test_demo_visitors_are_isolated(client):
    first = TestClient(app)
    second = TestClient(app)
    assert first.post("/api/auth/demo").status_code == 200
    assert second.post("/api/auth/demo").status_code == 200
    assert first.get("/api/auth/me").json()["email"] != second.get("/api/auth/me").json()[
        "email"
    ]
    meeting = first.post("/api/meetings/instant", json={}).json()
    code = meeting["meeting_code"]
    assert second.get(f"/api/meetings/{code}").status_code == 403
    assert code not in [
        m["meeting_code"] for m in second.get("/api/meetings/upcoming").json()
    ]
    # One visitor signing out everywhere must not revoke the other.
    assert second.post("/api/auth/logout-all").status_code == 200
    assert first.get("/api/auth/me").status_code == 200


def test_production_seed_creates_no_known_password_accounts(client):
    with SessionLocal() as db:
        for table in reversed(Base.metadata.sorted_tables):
            db.execute(table.delete())
        db.commit()
        seed_if_empty(db, "production")
    response = client.post(
        "/api/auth/login",
        json={"email": "priya@example.com", "password": "Priya@1234"},
    )
    assert response.status_code == 401


# --- Guests ------------------------------------------------------------------


def test_guest_account_cannot_use_account_features(room):
    host, _guest, code = room
    guest = TestClient(app)
    joined = guest.post(f"/api/meetings/{code}/invite-join", json={"display_name": "Walk-in"})
    assert joined.status_code == 200
    assert guest.post("/api/meetings/instant", json={}).status_code == 403
    assert (
        guest.post(
            "/api/meetings/schedule",
            json={"title": "Nope", "start_time": _future()},
        ).status_code
        == 403
    )
    assert guest.patch("/api/auth/me", json={"name": "Renamed"}).status_code == 403
    assert guest.post("/api/auth/logout-all").status_code == 403
    assert guest.get("/api/workspace/contacts").status_code == 403
    # In the meeting, ICE servers are fine; after it ends, they are not.
    assert guest.get("/api/rtc/ice-servers").status_code == 200
    assert host.post(f"/api/meetings/{code}/end").status_code == 200
    assert guest.get("/api/rtc/ice-servers").status_code == 403


def test_ice_servers_require_authentication(client):
    assert client.get("/api/rtc/ice-servers").status_code == 401


# --- Passcodes, removal, waiting room ---------------------------------------


def test_participant_never_receives_passcode_or_invite_token(client):
    host = signup_client("Host User", "host-pc@example.com")
    guest = signup_client("Guest User", "guest-pc@example.com")
    meeting = _passcode_meeting(host)
    code = meeting["meeting_code"]
    joined = guest.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Guest User", "passcode": meeting["passcode"]},
    )
    assert joined.status_code == 200
    assert joined.json()["passcode"] == ""
    assert joined.json()["invite_pwd"] == ""
    assert guest.get(f"/api/meetings/{code}").json()["passcode"] == ""
    assert host.get(f"/api/meetings/{code}").json()["passcode"] == meeting["passcode"]


def test_passcode_rotation_revokes_stale_participant_row(client):
    host = signup_client("Host User", "host-rot@example.com")
    guest = signup_client("Guest User", "guest-rot@example.com")
    meeting = _passcode_meeting(host)
    code = meeting["meeting_code"]
    old = meeting["passcode"]
    assert (
        guest.post(
            f"/api/meetings/{code}/join",
            json={"display_name": "Guest User", "passcode": old},
        ).status_code
        == 200
    )
    assert host.patch(f"/api/meetings/{code}", json={"passcode": "newpass1"}).status_code == 200
    stale = guest.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Guest User", "passcode": old},
    )
    assert stale.status_code == 403
    fresh = guest.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Guest User", "passcode": "newpass1"},
    )
    assert fresh.status_code == 200


def test_locked_meeting_rejects_rejoin(client):
    host = signup_client("Host User", "host-lock@example.com")
    guest = signup_client("Guest User", "guest-lock@example.com")
    meeting = _passcode_meeting(host)
    code = meeting["meeting_code"]
    assert (
        guest.post(
            f"/api/meetings/{code}/join",
            json={"display_name": "Guest User", "passcode": meeting["passcode"]},
        ).status_code
        == 200
    )
    assert guest.post(f"/api/meetings/{code}/leave").status_code == 200
    assert host.post(f"/api/meetings/{code}/join", json={"display_name": "Host User"}).status_code == 200
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        host_ws.send_json({"type": "lock-meeting", "enabled": True})
    locked = guest.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Guest User", "passcode": meeting["passcode"]},
    )
    assert locked.status_code == 423


def test_removal_persists_rotates_passcode_and_blocks_rejoin(client):
    host = signup_client("Host User", "host-rm@example.com")
    guest = signup_client("Guest User", "guest-rm@example.com")
    meeting = _passcode_meeting(host)
    code = meeting["meeting_code"]
    old_passcode = meeting["passcode"]
    old_pwd = meeting["invite_pwd"]
    assert (
        guest.post(
            f"/api/meetings/{code}/join",
            json={"display_name": "Guest User", "passcode": old_passcode},
        ).status_code
        == 200
    )
    assert host.post(f"/api/meetings/{code}/join", json={"display_name": "Host User"}).status_code == 200
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        host_ws.receive_json()  # peer-joined
        host_ws.send_json(
            {"type": "remove-participant", "peer_id": guest_welcome["peer_id"]}
        )
        rotated = _drain_until(host_ws, "passcode-rotated")
        assert rotated["passcode"] and rotated["passcode"] != old_passcode
        with pytest.raises(WebSocketDisconnect) as exc:
            while True:
                guest_ws.receive_json()
        assert exc.value.code == 4410
    # The removed account cannot rejoin, by passcode or invite link.
    assert (
        guest.post(
            f"/api/meetings/{code}/join",
            json={"display_name": "Guest User", "passcode": rotated["passcode"]},
        ).status_code
        == 403
    )
    walk_in = TestClient(app)
    assert (
        walk_in.post(
            f"/api/meetings/{code}/invite-join",
            json={"display_name": "Sneaky", "pwd": old_pwd},
        ).status_code
        == 403
    )
    assert (
        walk_in.post(
            f"/api/meetings/{code}/invite-join",
            json={"display_name": "Sneaky", "passcode": old_passcode},
        ).status_code
        == 403
    )
    # Removed users also lose notes/feedback/details access.
    assert guest.get(f"/api/meetings/{code}").status_code == 403
    assert (
        guest.put(f"/api/meetings/{code}/notes", json={"content": "x", "transcript": ""}).status_code
        == 403
    )
    # And a fresh socket is refused at the handshake.
    with pytest.raises(WebSocketDisconnect) as exc:
        with connect(guest, code, "Guest User") as ws:
            ws.receive_json()
    assert exc.value.code == 4410


def test_waiting_user_gets_no_details_notes_or_feedback(client):
    host = signup_client("Host User", "host-wait@example.com")
    guest = signup_client("Guest User", "guest-wait@example.com")
    meeting = host.post(
        "/api/meetings/schedule",
        json={
            "title": "Waiting",
            "start_time": _future(),
            "passcode": "secret1",
            "waiting_room": True,
            "join_anytime": True,
        },
    ).json()
    code = meeting["meeting_code"]
    joined = guest.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Guest User", "passcode": "secret1"},
    )
    assert joined.status_code == 200
    assert joined.json()["is_waiting"] is True
    assert joined.json()["passcode"] == ""
    assert guest.get(f"/api/meetings/{code}").status_code == 403
    assert (
        guest.put(f"/api/meetings/{code}/notes", json={"content": "x", "transcript": ""}).status_code
        == 403
    )
    assert (
        guest.post(
            f"/api/meetings/{code}/feedback", json={"rating": "good", "comment": ""}
        ).status_code
        == 403
    )


def test_unstarted_meeting_is_not_a_passcode_oracle(client):
    host = signup_client("Host User", "host-oracle@example.com")
    guest = signup_client("Guest User", "guest-oracle@example.com")
    meeting = host.post(
        "/api/meetings/schedule",
        json={"title": "Later", "start_time": _future(), "passcode": "secret1"},
    ).json()
    code = meeting["meeting_code"]
    wrong = guest.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Guest User", "passcode": "wrong99"},
    )
    right = guest.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Guest User", "passcode": "secret1"},
    )
    assert wrong.status_code == right.status_code == 403
    assert wrong.json()["detail"] == right.json()["detail"]


def test_stranger_cannot_leave_and_feedback_is_single_use(room):
    host, guest, code = room
    outsider = signup_client("Outsider", "outsider-leave@example.com")
    assert outsider.post(f"/api/meetings/{code}/leave").status_code == 403
    assert (
        guest.post(
            f"/api/meetings/{code}/feedback", json={"rating": "good", "comment": ""}
        ).status_code
        == 201
    )
    assert (
        guest.post(
            f"/api/meetings/{code}/feedback", json={"rating": "bad", "comment": "again"}
        ).status_code
        == 409
    )


def test_notes_permission_is_enforced_by_server(client):
    host = signup_client("Host User", "host-notes@example.com")
    guest = signup_client("Guest User", "guest-notes@example.com")
    meeting = host.post(
        "/api/meetings/schedule",
        json={
            "title": "No notes",
            "start_time": _future(),
            "join_anytime": True,
            "passcode_enabled": False,
            "notes_enabled": False,
            "ai_summary_enabled": False,
        },
    ).json()
    code = meeting["meeting_code"]
    assert meeting["notes_enabled"] is False
    assert meeting["ai_summary_enabled"] is False
    assert guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"}).status_code == 200
    assert (
        guest.put(f"/api/meetings/{code}/notes", json={"content": "x", "transcript": ""}).status_code
        == 403
    )
    assert host.post(f"/api/meetings/{code}/join", json={"display_name": "Host User"}).status_code == 200
    assert (
        host.put(f"/api/meetings/{code}/notes", json={"content": "x", "transcript": ""}).status_code
        == 200
    )
    with connect(host, code, "Host User") as host_ws:
        welcome = host_ws.receive_json()
        assert welcome["permissions"]["notes"] is False
        assert welcome["permissions"]["ai_summary"] is False


def test_personal_code_clash_and_revival_clears_old_access(client):
    host = signup_client("Host User", "host-pmi@example.com")
    guest = signup_client("Guest User", "guest-pmi@example.com")
    first = host.post(
        "/api/meetings/schedule",
        json={
            "title": "Personal",
            "start_time": _future(),
            "join_anytime": True,
            "passcode_enabled": False,
            "use_personal_code": True,
        },
    )
    assert first.status_code == 201
    code = first.json()["meeting_code"]
    clash = host.post(
        "/api/meetings/schedule",
        json={
            "title": "Personal again",
            "start_time": _future(2),
            "use_personal_code": True,
        },
    )
    assert clash.status_code == 409
    assert guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"}).status_code == 200
    assert host.post(f"/api/meetings/{code}/end").status_code == 200
    revived = host.post(
        "/api/meetings/schedule",
        json={
            "title": "Personal revived",
            "start_time": _future(3),
            "join_anytime": True,
            "passcode_enabled": False,
            "use_personal_code": True,
        },
    )
    assert revived.status_code == 201
    # The old participant row must not carry access into the new meeting.
    assert guest.get(f"/api/meetings/{code}").status_code == 403


# --- WebSocket host controls -------------------------------------------------


def _three_peer_room(room):
    host, guest, code = room
    third = signup_client("Third User", "third-sec@example.com")
    assert third.post(f"/api/meetings/{code}/join", json={"display_name": "Third User"}).status_code == 200
    return host, guest, third, code


def test_cohost_cannot_mute_owner_or_move_owner_or_persist_settings(room):
    host, guest, third, code = _three_peer_room(room)
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws, connect(third, code, "Third User") as third_ws:
        host_welcome = _drain_until(host_ws, "welcome")
        guest_welcome = _drain_until(guest_ws, "welcome")
        third_welcome = _drain_until(third_ws, "welcome")
        # Flush join-order presence noise from every queue.
        host_ws.send_json({"type": "chat", "text": "sync"})
        for ws in (host_ws, guest_ws, third_ws):
            _drain_until(ws, "chat")

        host_ws.send_json({"type": "make-host", "peer_id": guest_welcome["peer_id"]})
        _drain_until(guest_ws, "role-changed")
        _drain_until(third_ws, "role-changed")
        _drain_until(host_ws, "role-changed")

        # Mute-all from the co-host reaches the participant, never the owner.
        guest_ws.send_json({"type": "mute-all"})
        assert third_ws.receive_json()["type"] == "mute-all"
        guest_ws.send_json({"type": "chat", "text": "after mute"})
        assert host_ws.receive_json()["type"] == "chat"

        # A co-host breakout-open cannot move the owner out of group 0.
        guest_ws.send_json(
            {
                "type": "breakout-open",
                "rooms": ["Room 1"],
                "assignments": {
                    host_welcome["peer_id"]: 1,
                    third_welcome["peer_id"]: 1,
                    guest_welcome["peer_id"]: 0,
                },
                "options": {"auto_move": True},
            }
        )
        state = _drain_until(host_ws, "breakouts")
        assert state["groups"][host_welcome["peer_id"]] == 0
        _drain_until(guest_ws, "breakouts")
        _drain_until(third_ws, "breakouts")

        # Co-host lock toggle is session-only; the owner's persists.
        guest_ws.send_json({"type": "lock-meeting", "enabled": True})
        _drain_until(host_ws, "meeting-locked")
        _drain_until(third_ws, "meeting-locked")
        with SessionLocal() as db:
            assert db.get(Meeting, _meeting_id(code)).locked in (0, False)
        host_ws.send_json({"type": "lock-meeting", "enabled": True})
        _drain_until(third_ws, "meeting-locked")
        with SessionLocal() as db:
            assert db.get(Meeting, _meeting_id(code)).locked in (1, True)


def _meeting_id(code):
    with SessionLocal() as db:
        return db.query(Meeting).filter(Meeting.meeting_code == code).one().id


def test_revoke_cohost_demotes_every_tab(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as tab_one, connect(guest, code, "Guest User") as tab_two:
        _drain_until(host_ws, "welcome")
        first = _drain_until(tab_one, "welcome")
        _drain_until(tab_two, "welcome")
        # Flush join-order presence noise from every queue.
        host_ws.send_json({"type": "chat", "text": "sync"})
        for ws in (host_ws, tab_one, tab_two):
            _drain_until(ws, "chat")

        host_ws.send_json({"type": "make-host", "peer_id": first["peer_id"]})
        _drain_until(tab_two, "role-changed")
        host_ws.send_json({"type": "revoke-host", "peer_id": first["peer_id"]})
        _drain_until(tab_two, "role-changed")
        tab_two.send_json({"type": "mute-all"})
        error = _drain_until(tab_two, "error")
        assert "host" in error["message"].lower()


def test_participant_cannot_open_whiteboard_until_host_allows(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        _drain_until(host_ws, "welcome")
        _drain_until(guest_ws, "welcome")
        host_ws.send_json({"type": "chat", "text": "sync"})
        _drain_until(host_ws, "chat")
        _drain_until(guest_ws, "chat")
        # Opening a whiteboard forces it onto everyone's screen, so a
        # participant cannot start one by default.
        guest_ws.send_json({"type": "whiteboard-share", "enabled": True})
        error = _drain_until(guest_ws, "error")
        assert "host" in error["message"].lower()
        # The host may allow participants to initiate whiteboards; even
        # then, drawing stays a separate permission.
        host_ws.send_json(
            {"type": "permissions", "permissions": {"whiteboard_share": True}}
        )
        _drain_until(host_ws, "permissions")
        _drain_until(guest_ws, "permissions")
        guest_ws.send_json({"type": "whiteboard-share", "enabled": True})
        opened = _drain_until(host_ws, "whiteboard-share")
        assert opened["enabled"] is True
        _drain_until(guest_ws, "whiteboard-share")
        guest_ws.send_json(
            {
                "type": "whiteboard-stroke",
                "stroke": {"color": "#ff0000", "width": 3, "points": [[0.1, 0.1], [0.2, 0.2]]},
            }
        )
        error = _drain_until(guest_ws, "error")
        assert "whiteboard" in error["message"].lower()
        guest_ws.send_json({"type": "whiteboard-clear"})
        assert _drain_until(guest_ws, "error")["type"] == "error"


def test_cohost_can_open_whiteboard(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_welcome = guest_ws.receive_json()
        host_ws.receive_json()
        host_ws.send_json({"type": "make-host", "peer_id": guest_welcome["peer_id"]})
        _drain_until(host_ws, "role-changed")
        _drain_until(guest_ws, "role-changed")
        _drain_until(guest_ws, "waiting-list")
        guest_ws.send_json({"type": "whiteboard-share", "enabled": True})
        opened = _drain_until(host_ws, "whiteboard-share")
        assert opened["enabled"] is True
        assert opened["peer_id"] == guest_welcome["peer_id"]


def test_breakout_media_state_does_not_leak_across_groups(room):
    host, guest, third, code = _three_peer_room(room)
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws, connect(third, code, "Third User") as third_ws:
        _drain_until(host_ws, "welcome")
        guest_welcome = _drain_until(guest_ws, "welcome")
        _drain_until(host_ws, "peer-joined")
        _drain_until(third_ws, "welcome")
        _drain_until(host_ws, "peer-joined")
        host_ws.send_json(
            {
                "type": "breakout-open",
                "rooms": ["Room 1"],
                "assignments": {guest_welcome["peer_id"]: 1},
                "options": {"auto_move": True},
            }
        )
        for ws in (host_ws, guest_ws, third_ws):
            _drain_until(ws, "breakouts")
        third_ws.send_json({"type": "media-state", "muted": True, "video_off": False})
        assert _drain_until(host_ws, "media-state")["type"] == "media-state"
        # The breakout peer's next message is its own chat echo, proving
        # the media-state never crossed groups. (Raw receive on purpose:
        # join noise was already flushed by the breakouts drain above.)
        guest_ws.send_json({"type": "chat", "text": "room one"})
        assert guest_ws.receive_json()["type"] == "chat"


def test_rename_lock_cannot_be_bypassed_by_reconnect_name(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        guest_ws.receive_json()
        host_ws.receive_json()
        host_ws.send_json(
            {"type": "permissions", "permissions": {"rename_self": False}}
        )
        guest_ws.receive_json()
        host_ws.receive_json()
        # A second connection claiming a new name in the handshake must
        # keep the name from the participant record while renaming is off.
        with connect(guest, code, "Hacked Name") as second_tab:
            welcome = second_tab.receive_json()
            joined = host_ws.receive_json()
            assert joined["peer"]["display_name"] == "Guest User"
            assert welcome["peer_id"] == joined["peer"]["peer_id"]


def test_ws_malformed_oversized_and_flood_are_handled(room):
    host, _guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        host_ws.send_text("this is not json")
        assert host_ws.receive_json()["type"] == "error"
        host_ws.send_json({"type": "chat", "text": "still alive"})
        assert host_ws.receive_json()["text"] == "still alive"
        host_ws.send_json(
            {
                "type": "offer",
                "to": "nobody",
                "sdp": {"type": "offer", "sdp": "x" * 70_000},
            }
        )
        assert host_ws.receive_json()["type"] == "error"
        for index in range(25):
            host_ws.send_json({"type": "chat", "text": f"flood {index}"})
        errors = 0
        for _ in range(25):
            if host_ws.receive_json()["type"] == "error":
                errors += 1
        assert errors >= 1


def test_fourth_simultaneous_socket_is_rejected(room):
    host, _guest, code = room
    sockets = []
    try:
        for _ in range(3):
            ws = connect(host, code, "Host User").__enter__()
            ws.receive_json()
            sockets.append(ws)
        with pytest.raises(WebSocketDisconnect) as exc:
            with connect(host, code, "Host User") as ws:
                ws.receive_json()
        assert exc.value.code == 4413
    finally:
        for ws in sockets:
            ws.close()


def test_peer_payloads_do_not_expose_user_ids(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws, connect(
        guest, code, "Guest User"
    ) as guest_ws:
        host_ws.receive_json()
        welcome = guest_ws.receive_json()
        joined = host_ws.receive_json()
        assert all("user_id" not in peer for peer in welcome["participants"])
        assert "user_id" not in joined["peer"]


# --- Validation / mass assignment / races ------------------------------------


def test_validation_rejects_weak_passcode_blank_names_and_long_passwords(client):
    host = signup_client("Host User", "host-val@example.com")
    assert (
        host.post(
            "/api/meetings/schedule",
            json={"title": "Weak", "start_time": _future(), "passcode": "1"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/auth/signup",
            json={"name": " ", "email": "blank@example.com", "password": "Password@1"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/auth/signup",
            json={
                "name": "Long",
                "email": "long@example.com",
                "password": "é" * 38 + "a1",
            },
        ).status_code
        == 422
    )
    assert (
        host.post(
            "/api/workspace/contacts", json={"name": "Bad", "email": "not-an-email"}
        ).status_code
        == 422
    )
    conversation = host.post(
        "/api/workspace/chats", json={"peer_name": "Peer", "peer_email": "peer@example.com"}
    ).json()
    assert (
        host.post(
            f"/api/workspace/chats/{conversation['id']}/messages", json={"text": "   "}
        ).status_code
        == 422
    )


def test_mass_assignment_cannot_change_host_or_role(client):
    host = signup_client("Host User", "host-mass@example.com")
    other = signup_client("Other User", "other-mass@example.com")
    other_id = other.get("/api/auth/me").json()["id"]
    meeting = host.post(
        "/api/meetings/instant", json={"host_id": other_id, "is_admin": True}
    ).json()
    assert meeting["host_name"] == "Host User"
    patched = host.patch(
        f"/api/meetings/{meeting['meeting_code']}", json={"host_id": other_id}
    )
    assert patched.status_code == 200
    assert patched.json()["host_name"] == "Host User"
    signup = client.post(
        "/api/auth/signup",
        json={
            "name": "Sneaky",
            "email": "sneaky@example.com",
            "password": "Password@1",
            "is_admin": True,
            "role": "admin",
        },
    )
    assert signup.status_code == 201
    assert "is_admin" not in signup.json()


def test_concurrent_same_slot_booking_books_exactly_once(client):
    host = signup_client("Host User", "host-book@example.com")
    page = host.post("/api/scheduler/booking-pages", json={"name": "Office hours"}).json()
    slot = _future(2)
    results = []
    barrier = threading.Barrier(6)

    def book(index):
        visitor = TestClient(app)
        barrier.wait(timeout=10)
        response = visitor.post(
            f"/api/scheduler/booking-pages/{page['slug']}/book",
            json={"visitor_name": f"Visitor {index}", "start_time": slot},
        )
        results.append(response.status_code)

    threads = [threading.Thread(target=book, args=(i,)) for i in range(6)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    assert results.count(200) == 1
    assert set(results) <= {200, 409}


def test_concurrent_signups_same_email_one_wins_rest_conflict(client):
    results = []
    barrier = threading.Barrier(6)

    def signup():
        visitor = TestClient(app)
        barrier.wait(timeout=10)
        response = visitor.post(
            "/api/auth/signup",
            json={
                "name": "Racer",
                "email": "racer@example.com",
                "password": "Password@1",
            },
        )
        results.append(response.status_code)

    threads = [threading.Thread(target=signup) for _ in range(6)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    assert results.count(201) == 1
    # Losers conflict (409) or hit the signup limiter (429); never a 500.
    assert set(results) <= {201, 409, 429}


def test_booking_horizon_and_poll_answer_dedup(client):
    host = signup_client("Host User", "host-poll@example.com")
    page = host.post("/api/scheduler/booking-pages", json={"name": "Far future"}).json()
    far = host.post(
        f"/api/scheduler/booking-pages/{page['slug']}/book",
        json={"visitor_name": "Visitor", "start_time": "9999-01-01T09:00:00Z"},
    )
    assert far.status_code == 400
    slot = _future(3)
    poll = host.post(
        "/api/scheduler/polls",
        json={"name": "Pick a time", "slots": [slot], "duration_minutes": 30},
    ).json()
    visitor = TestClient(app)
    for _ in range(2):
        assert (
            visitor.post(
                f"/api/scheduler/polls/{poll['slug']}/answer",
                json={"responder_name": "Sam", "chosen_slot": slot},
            ).status_code
            == 200
        )
    mine = host.get("/api/scheduler/polls").json()
    assert len(mine[0]["responses"]) == 1
