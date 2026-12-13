"""Whiteboard participant controls: the host's in-meeting toggles
("Allow participants to draw" / "Allow participants to open
whiteboard") are enforced by the server, live."""

from tests.test_signaling import connect, room, signup_client  # noqa: F401  (room is a fixture)

STROKE = {"color": "#000000", "width": 3, "points": [[0.1, 0.1], [0.2, 0.2]]}


def test_participant_draw_follows_host_toggle(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()  # welcome
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()  # welcome
            host_ws.receive_json()  # peer-joined guest

            # Host opens the whiteboard.
            host_ws.send_json({"type": "whiteboard-share", "enabled": True})
            assert host_ws.receive_json()["type"] == "whiteboard-share"
            assert guest_ws.receive_json()["type"] == "whiteboard-share"

            # Drawing is off for participants by default: refused.
            guest_ws.send_json({"type": "whiteboard-stroke", "stroke": STROKE})
            refused = guest_ws.receive_json()
            assert refused["type"] == "error"

            # Host turns participant drawing on; the permission
            # broadcast reaches everyone and strokes now relay.
            host_ws.send_json({"type": "permissions", "permissions": {"whiteboard": True}})
            assert host_ws.receive_json()["type"] == "permissions"
            broadcast = guest_ws.receive_json()
            assert broadcast["type"] == "permissions"
            assert broadcast["permissions"]["whiteboard"] is True

            guest_ws.send_json({"type": "whiteboard-stroke", "stroke": STROKE})
            relayed = host_ws.receive_json()
            assert relayed["type"] == "whiteboard-stroke"

            # Turning it back off refuses strokes again.
            host_ws.send_json({"type": "permissions", "permissions": {"whiteboard": False}})
            assert host_ws.receive_json()["type"] == "permissions"
            assert guest_ws.receive_json()["type"] == "permissions"
            guest_ws.send_json({"type": "whiteboard-stroke", "stroke": STROKE})
            assert guest_ws.receive_json()["type"] == "error"


def test_participant_open_follows_host_toggle(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()  # welcome
        with connect(guest, code, "Guest User") as guest_ws:
            guest_ws.receive_json()  # welcome
            host_ws.receive_json()  # peer-joined guest

            # Participants cannot open the whiteboard by default.
            guest_ws.send_json({"type": "whiteboard-share", "enabled": True})
            assert guest_ws.receive_json()["type"] == "error"

            # Host allows it; the participant can now open it.
            host_ws.send_json({"type": "permissions", "permissions": {"whiteboard_share": True}})
            assert host_ws.receive_json()["type"] == "permissions"
            assert guest_ws.receive_json()["type"] == "permissions"

            guest_ws.send_json({"type": "whiteboard-share", "enabled": True})
            opened = guest_ws.receive_json()
            assert opened["type"] == "whiteboard-share"
            assert opened["enabled"] is True
            assert host_ws.receive_json()["type"] == "whiteboard-share"
