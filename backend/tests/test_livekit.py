"""LiveKit SFU tests: token gating, grant mapping, host controls.

The LiveKit HTTP API is mocked at the service boundary; what is
under test is this backend's authorization and grant logic, which
is where a mistake would leak media to the wrong people.
"""

import json

import jwt
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.services import livekit as livekit_service

SECRET = "test-livekit-secret"


@pytest.fixture()
def sfu_settings():
    settings = get_settings()
    original = (settings.livekit_url, settings.livekit_api_key, settings.livekit_api_secret)
    settings.livekit_url = "wss://test.livekit.cloud"
    settings.livekit_api_key = "testkey"
    settings.livekit_api_secret = SECRET
    yield settings
    settings.livekit_url, settings.livekit_api_key, settings.livekit_api_secret = original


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
    host = signup_client("Host User", "sfu-host@example.com")
    guest = signup_client("Guest User", "sfu-guest@example.com")
    meeting = host.post("/api/meetings/instant", json={}).json()
    code = meeting["meeting_code"]
    assert host.patch(f"/api/meetings/{code}", json={"passcode_enabled": False}).status_code == 200
    assert host.post(f"/api/meetings/{code}/join", json={"display_name": "Host User"}).status_code == 200
    assert guest.post(f"/api/meetings/{code}/join", json={"display_name": "Guest User"}).status_code == 200
    return host, guest, code


def connect(client: TestClient, code: str, name: str):
    return client.websocket_connect(f"/api/ws/meetings/{code}?display_name={name}")


def receive_until(ws, *types: str, limit: int = 30):
    for _ in range(limit):
        message = ws.receive_json()
        if message.get("type") in types:
            return message
    raise AssertionError(f"no message of type {types} within {limit} frames")


def decode(token: str) -> dict:
    return jwt.decode(token, SECRET, algorithms=["HS256"], options={"verify_aud": False})


# ---- grant mapping (pure) -------------------------------------------


def test_room_name_main_and_breakout():
    assert livekit_service.room_name("12345678901", 0) == "12345678901"
    assert livekit_service.room_name("12345678901", 2) == "12345678901-b2"


def test_grants_host_publishes_everything():
    grants = livekit_service.build_grants("host", {"share_screen": False})
    assert grants["canPublish"] is True
    assert grants["canSubscribe"] is True
    assert grants["canPublishData"] is False
    assert "screen_share" in grants["canPublishSources"]


def test_grants_participant_screen_share_follows_permission():
    allowed = livekit_service.build_grants("participant", {"share_screen": True})
    denied = livekit_service.build_grants("participant", {"share_screen": False})
    assert "screen_share" in allowed["canPublishSources"]
    assert denied["canPublishSources"] == ["camera", "microphone"]


def test_find_mic_track_sid():
    participant = {"tracks": [
        {"sid": "TR_cam", "type": "VIDEO", "source": "CAMERA"},
        {"sid": "TR_mic", "type": "AUDIO", "source": "MICROPHONE"},
        {"sid": "TR_screen", "type": "VIDEO", "source": "SCREEN_SHARE"},
    ]}
    assert livekit_service.find_mic_track_sid(participant) == "TR_mic"
    assert livekit_service.find_mic_track_sid({"tracks": []}) is None


def test_minted_token_claims(sfu_settings):
    token = livekit_service.mint_access_token(
        sfu_settings,
        room="12345678901-b1",
        identity="42",
        name="Guest User",
        role="participant",
        owner=False,
        peer_id="peer-abc",
        permissions={"share_screen": True},
    )
    claims = decode(token)
    assert claims["iss"] == "testkey"
    assert claims["sub"] == "42"
    assert claims["name"] == "Guest User"
    assert claims["video"]["roomJoin"] is True
    assert claims["video"]["room"] == "12345678901-b1"
    metadata = json.loads(claims["metadata"])
    assert metadata == {"role": "participant", "owner": False, "peer_id": "peer-abc"}


# ---- token endpoint gating ------------------------------------------


def test_token_requires_sfu_configuration(room):
    _host, guest, code = room
    response = guest.post("/api/rtc/token", json={"code": code})
    assert response.status_code == 503


def test_token_refused_before_joining(room, sfu_settings):
    _host, guest, code = room
    # REST-joined but no live socket: admission is a socket decision.
    response = guest.post("/api/rtc/token", json={"code": code})
    assert response.status_code == 403


def test_token_issued_to_admitted_participant(room, sfu_settings):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        receive_until(host_ws, "welcome")
        with connect(guest, code, "Guest User") as guest_ws:
            welcome = receive_until(guest_ws, "welcome")
            assert welcome["admission"] == "admitted"
            response = guest.post(
                "/api/rtc/token",
                json={"code": code, "peer_id": welcome["peer_id"]},
            )
            assert response.status_code == 200
            body = response.json()
            assert body["room"] == code
            assert body["url"] == "wss://test.livekit.cloud"
            claims = decode(body["token"])
            assert claims["video"]["room"] == code
            assert json.loads(claims["metadata"])["peer_id"] == welcome["peer_id"]


def test_token_refused_in_waiting_room_until_admitted(room, sfu_settings):
    host, _guest, code = room
    late_guest = signup_client("Waiting Guest", "sfu-waiting@example.com")
    with connect(host, code, "Host User") as host_ws:
        receive_until(host_ws, "welcome")
        # The change is broadcast to everyone except the host who made
        # it; the guest's welcome below is the observable proof.
        host_ws.send_json({"type": "waiting-room", "enabled": True})
        joined = late_guest.post(
            f"/api/meetings/{code}/join", json={"display_name": "Waiting Guest"}
        )
        assert joined.status_code == 200
        assert joined.json()["is_waiting"] is True
        with connect(late_guest, code, "Waiting Guest") as guest_ws:
            welcome = receive_until(guest_ws, "welcome")
            assert welcome["admission"] == "waiting"
            notice = host_ws.receive_json()
            assert notice["type"] == "peer-waiting"
            response = late_guest.post("/api/rtc/token", json={"code": code})
            assert response.status_code == 403
            host_ws.send_json(
                {"type": "admit-participant", "peer_id": notice["peer"]["peer_id"]}
            )
            receive_until(guest_ws, "admitted")
            response = late_guest.post("/api/rtc/token", json={"code": code})
            assert response.status_code == 200


def test_token_room_follows_breakout_group(room, sfu_settings):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        receive_until(host_ws, "welcome")
        with connect(guest, code, "Guest User") as guest_ws:
            guest_welcome = receive_until(guest_ws, "welcome")
            host_ws.send_json({
                "type": "breakout-open",
                "rooms": ["Room 1"],
                "assignments": {guest_welcome["peer_id"]: 1},
                "options": {"auto_move": True, "allow_return": True, "allow_choose": False, "auto_return": False},
            })
            receive_until(guest_ws, "breakouts")
            response = guest.post("/api/rtc/token", json={"code": code})
            assert response.status_code == 200
            assert response.json()["room"] == f"{code}-b1"


# ---- host controls ----------------------------------------------------


@pytest.fixture()
def fake_livekit(monkeypatch):
    calls: list[tuple[str, dict]] = []

    def fake_twirp(settings, room, method, body):
        calls.append((method, body))
        if method == "ListParticipants":
            return {"participants": [
                {"identity": body_identity, "tracks": [
                    {"sid": "TR_mic", "type": "AUDIO", "source": "MICROPHONE", "muted": False},
                ]},
            ]}
        return {}

    body_identity = "0"
    monkeypatch.setattr(livekit_service, "_twirp", fake_twirp)
    return calls


def test_participant_cannot_use_host_controls(room, sfu_settings, fake_livekit):
    host, guest, code = room
    guest_id = guest.get("/api/auth/me").json()["id"]
    with connect(host, code, "Host User") as host_ws:
        receive_until(host_ws, "welcome")
        with connect(guest, code, "Guest User") as guest_ws:
            guest_peer = receive_until(guest_ws, "welcome")["peer_id"]
            response = guest.post(
                f"/api/meetings/{code}/sfu/mute",
                json={"peer_id": guest_peer, "muted": True},
            )
            assert response.status_code == 403
            response = guest.post(f"/api/meetings/{code}/sfu/mute-all")
            assert response.status_code == 403
            response = guest.post(
                f"/api/meetings/{code}/sfu/remove", json={"peer_id": guest_peer}
            )
            assert response.status_code == 403
    assert fake_livekit == []


def test_host_mute_enforces_through_sfu(room, sfu_settings, monkeypatch):
    host, guest, code = room
    guest_id = guest.get("/api/auth/me").json()["id"]
    calls: list[tuple[str, dict]] = []

    def fake_twirp(settings, room_name, method, body):
        calls.append((method, body))
        if method == "ListParticipants":
            return {"participants": [
                {"identity": str(guest_id), "tracks": [
                    {"sid": "TR_mic", "type": "AUDIO", "source": "MICROPHONE", "muted": False},
                ]},
            ]}
        return {}

    monkeypatch.setattr(livekit_service, "_twirp", fake_twirp)
    with connect(host, code, "Host User") as host_ws:
        receive_until(host_ws, "welcome")
        with connect(guest, code, "Guest User") as guest_ws:
            guest_peer = receive_until(guest_ws, "welcome")["peer_id"]
            response = host.post(
                f"/api/meetings/{code}/sfu/mute",
                json={"peer_id": guest_peer, "muted": True},
            )
            assert response.status_code == 200
            mute_calls = [body for method, body in calls if method == "MutePublishedTrack"]
            assert mute_calls == [{
                "room": code,
                "identity": str(guest_id),
                "track_sid": "TR_mic",
                "muted": True,
            }]
            # The target's client is told, so its UI matches the SFU.
            receive_until(guest_ws, "force-mute")


def test_host_remove_disconnects_and_blocks_token(room, sfu_settings, monkeypatch):
    host, guest, code = room
    guest_id = guest.get("/api/auth/me").json()["id"]
    calls: list[tuple[str, dict]] = []

    def fake_twirp(settings, room_name, method, body):
        calls.append((method, body))
        return {}

    monkeypatch.setattr(livekit_service, "_twirp", fake_twirp)
    with connect(host, code, "Host User") as host_ws:
        receive_until(host_ws, "welcome")
        with connect(guest, code, "Guest User") as guest_ws:
            guest_peer = receive_until(guest_ws, "welcome")["peer_id"]
            response = host.post(
                f"/api/meetings/{code}/sfu/remove", json={"peer_id": guest_peer}
            )
            assert response.status_code == 200
            remove_calls = [body for method, body in calls if method == "RemoveParticipant"]
            assert {"room": code, "identity": str(guest_id)} in remove_calls
            receive_until(guest_ws, "removed")
    # Removed accounts stay refused at the token endpoint.
    response = guest.post("/api/rtc/token", json={"code": code})
    assert response.status_code == 403


def test_cohost_cannot_mute_owner(room, sfu_settings, monkeypatch):
    host, guest, code = room
    host_id = host.get("/api/auth/me").json()["id"]
    monkeypatch.setattr(livekit_service, "_twirp", lambda *args: {})
    with connect(host, code, "Host User") as host_ws:
        host_welcome = receive_until(host_ws, "welcome")
        with connect(guest, code, "Guest User") as guest_ws:
            guest_welcome = receive_until(guest_ws, "welcome")
            host_ws.send_json({"type": "make-host", "peer_id": guest_welcome["peer_id"]})
            receive_until(guest_ws, "role-changed", "peer-joined")
            host_peer = host_welcome["peer_id"]
            response = guest.post(
                f"/api/meetings/{code}/sfu/mute",
                json={"peer_id": host_peer, "muted": True},
            )
            assert response.status_code == 403
