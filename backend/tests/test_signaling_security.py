"""Breakout scoping, owner protection and waiting-room regression tests.

These cover server-side enforcement that used to exist only in the
client: signaling relay, whiteboard/reaction/hand broadcasts and the
stored whiteboard must stay inside one breakout group, a co-host must
not rename the meeting owner, and turning the waiting room off must
admit the people already waiting.
"""

from tests.test_signaling import connect, room, signup_client  # noqa: F401  (room is a fixture)


def _open_breakout(host_ws, rooms, assignments, *sockets):
    host_ws.send_json({"type": "breakout-open", "rooms": rooms, "assignments": assignments, "options": {"auto_move": True}})
    for ws in sockets:
        message = ws.receive_json()
        assert message["type"] == "breakouts"
        assert message["rooms"] == rooms


def test_relay_blocked_across_breakout_groups(room):
    host, guest, code = room
    third = signup_client("Third User", "third-relay@example.com")
    assert third.post(f"/api/meetings/{code}/join", json={"display_name": "Third User"}).status_code == 200
    with connect(host, code, "Host User") as host_ws:
        host_welcome = host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_welcome = guest_ws.receive_json()
            host_ws.receive_json()  # peer-joined guest
            with connect(third, code, "Third User") as third_ws:
                third_welcome = third_ws.receive_json()
                host_ws.receive_json()  # peer-joined third
                guest_ws.receive_json()  # peer-joined third

                # Guest + third move to Room 1; the host stays in main.
                _open_breakout(
                    host_ws,
                    ["Room 1"],
                    {guest_welcome["peer_id"]: 1, third_welcome["peer_id"]: 1},
                    host_ws,
                    guest_ws,
                    third_ws,
                )

                # Same-group relay still works.
                guest_ws.send_json(
                    {"type": "offer", "to": third_welcome["peer_id"], "sdp": {"type": "offer", "sdp": "x"}}
                )
                relayed = third_ws.receive_json()
                assert relayed["type"] == "offer"
                assert relayed["from"] == guest_welcome["peer_id"]

                # Cross-group relay is refused by the server, even though
                # a crafted client can address the host's peer id.
                guest_ws.send_json(
                    {"type": "offer", "to": host_welcome["peer_id"], "sdp": {"type": "offer", "sdp": "x"}}
                )
                refused = guest_ws.receive_json()
                assert refused == {"type": "error", "message": "Peer not found"}

                # The host's next message is its own main-session chat,
                # proving no offer was relayed across the boundary.
                host_ws.send_json({"type": "chat", "text": "main session only"})
                assert host_ws.receive_json()["type"] == "chat"


def test_breakout_whiteboard_reaction_and_hand_do_not_leak(room):
    host, guest, code = room
    third = signup_client("Third User", "third-board@example.com")
    assert third.post(f"/api/meetings/{code}/join", json={"display_name": "Third User"}).status_code == 200
    stroke = {"color": "#000000", "width": 3, "points": [[0.1, 0.1], [0.2, 0.2]]}
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_welcome = guest_ws.receive_json()
            host_ws.receive_json()
            with connect(third, code, "Third User") as third_ws:
                third_welcome = third_ws.receive_json()
                host_ws.receive_json()
                guest_ws.receive_json()

                _open_breakout(
                    host_ws,
                    ["Room 1"],
                    {guest_welcome["peer_id"]: 1, third_welcome["peer_id"]: 1},
                    host_ws,
                    guest_ws,
                    third_ws,
                )
                host_ws.send_json({"type": "permissions", "permissions": {"whiteboard": True}})
                for ws in (host_ws, guest_ws, third_ws):
                    assert ws.receive_json()["type"] == "permissions"

                # Everything the guest does inside Room 1 reaches the
                # third user in the same room...
                guest_ws.send_json({"type": "whiteboard-stroke", "stroke": stroke})
                assert third_ws.receive_json()["type"] == "whiteboard-stroke"
                guest_ws.send_json({"type": "reaction", "emoji": "🎉"})
                assert third_ws.receive_json()["type"] == "reaction"
                guest_ws.send_json({"type": "raise-hand", "raised": True})
                assert third_ws.receive_json()["type"] == "hand-raised"

                # ...but none of it reaches the host in the main session:
                # the host's next message is its own chat.
                host_ws.send_json({"type": "chat", "text": "main session only"})
                assert host_ws.receive_json()["type"] == "chat"

                # A late joiner to the main session does not inherit
                # Room 1's stored whiteboard either.
                late = signup_client("Late User", "late-main@example.com")
                assert late.post(f"/api/meetings/{code}/join", json={"display_name": "Late User"}).status_code == 200
                with connect(late, code, "Late User") as late_ws:
                    welcome = late_ws.receive_json()
                    assert welcome["whiteboard"] == []


def test_cohost_cannot_rename_owner(room):
    host, guest, code = room
    with connect(host, code, "Host User") as host_ws:
        host_welcome = host_ws.receive_json()
        with connect(guest, code, "Guest User") as guest_ws:
            guest_welcome = guest_ws.receive_json()
            host_ws.receive_json()

            host_ws.send_json({"type": "make-host", "peer_id": guest_welcome["peer_id"]})
            assert host_ws.receive_json()["type"] == "role-changed"
            assert guest_ws.receive_json()["type"] == "role-changed"
            assert guest_ws.receive_json()["type"] == "waiting-list"

            # Renaming the owner is refused for a co-host, like mute,
            # remove and co-host changes already were.
            guest_ws.send_json(
                {"type": "rename", "name": "Renamed Host", "peer_id": host_welcome["peer_id"]}
            )
            refused = guest_ws.receive_json()
            assert refused == {"type": "error", "message": "Co-hosts cannot do that to the host"}

            # The owner can still rename the co-host.
            host_ws.send_json(
                {"type": "rename", "name": "Co Host", "peer_id": guest_welcome["peer_id"]}
            )
            renamed = guest_ws.receive_json()
            assert renamed == {
                "type": "peer-renamed",
                "peer_id": guest_welcome["peer_id"],
                "display_name": "Co Host",
            }
            assert host_ws.receive_json()["type"] == "peer-renamed"


def test_turning_waiting_room_off_admits_waiting_peers(room):
    host, _guest, code = room
    waiting_guest = signup_client("Waiting Guest", "waiting-off@example.com")
    with connect(host, code, "Host User") as host_ws:
        host_welcome = host_ws.receive_json()
        host_ws.send_json({"type": "waiting-room", "enabled": True})
        joined = waiting_guest.post(
            f"/api/meetings/{code}/join", json={"display_name": "Waiting Guest"}
        )
        assert joined.status_code == 200
        assert joined.json()["is_waiting"] is True

        with connect(waiting_guest, code, "Waiting Guest") as guest_ws:
            assert guest_ws.receive_json()["admission"] == "waiting"
            assert host_ws.receive_json()["type"] == "peer-waiting"

            # Switching the waiting room off lets the waiting guest in
            # without a separate Admit click.
            host_ws.send_json({"type": "waiting-room", "enabled": False})
            admitted = guest_ws.receive_json()
            assert admitted["type"] == "admitted"
            assert [p["peer_id"] for p in admitted["participants"]] == [host_welcome["peer_id"]]
            assert host_ws.receive_json()["type"] == "peer-joined"

            guest_ws.send_json({"type": "chat", "text": "I am in"})
            assert host_ws.receive_json()["text"] == "I am in"



def test_auto_end_ends_hostless_meeting(room, monkeypatch):
    import asyncio

    from app.routers import signaling as signaling_router

    monkeypatch.setattr(signaling_router, "HOST_DISCONNECT_GRACE_SECONDS", 0.01)
    host, _guest, code = room
    meeting_id = host.get(f"/api/meetings/{code}").json()["id"]
    # No host socket is connected: the grace timer ends the meeting
    # instead of leaving it live and joinable forever.
    asyncio.run(signaling_router._auto_end_meeting(code, meeting_id))
    assert host.get(f"/api/meetings/{code}").json()["status"] == "ended"


def test_auto_end_skips_when_host_is_present(room, monkeypatch):
    import asyncio

    from app.routers import signaling as signaling_router

    monkeypatch.setattr(signaling_router, "HOST_DISCONNECT_GRACE_SECONDS", 0.01)
    host, _guest, code = room
    meeting_id = host.get(f"/api/meetings/{code}").json()["id"]
    with connect(host, code, "Host User") as host_ws:
        host_ws.receive_json()
        asyncio.run(signaling_router._auto_end_meeting(code, meeting_id))
    assert host.get(f"/api/meetings/{code}").json()["status"] != "ended"


def test_reconnect_cancels_pending_auto_end(room, monkeypatch):
    import asyncio

    from app.routers import signaling as signaling_router

    monkeypatch.setattr(signaling_router, "HOST_DISCONNECT_GRACE_SECONDS", 0.2)
    host, _guest, code = room
    meeting_id = host.get(f"/api/meetings/{code}").json()["id"]

    async def schedule_then_cancel():
        signaling_router._schedule_auto_end(code, meeting_id)
        task = signaling_router._pending_auto_end[code]
        signaling_router._cancel_auto_end(code)
        await asyncio.sleep(0.4)
        return task

    task = asyncio.run(schedule_then_cancel())
    assert task.cancelled()
    assert host.get(f"/api/meetings/{code}").json()["status"] != "ended"
