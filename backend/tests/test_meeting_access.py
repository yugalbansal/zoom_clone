"""Meeting data must not be enumerable by guessing the meeting code.

An authenticated outsider who has never joined gets neither the
participant list nor the full meeting details; the public invite
endpoint remains the minimal join-page lookup.
"""

from tests.test_signaling import room, signup_client  # noqa: F401  (room is a fixture)


def test_outsider_cannot_list_participants(room):
    host, guest, code = room
    outsider = signup_client("Outsider", "outsider-participants@example.com")

    assert outsider.get(f"/api/meetings/{code}/participants").status_code == 403
    # The host and an admitted participant still can.
    assert host.get(f"/api/meetings/{code}/participants").status_code == 200
    assert guest.get(f"/api/meetings/{code}/participants").status_code == 200


def test_outsider_cannot_read_meeting_details(room):
    host, guest, code = room
    outsider = signup_client("Outsider", "outsider-details@example.com")

    assert outsider.get(f"/api/meetings/{code}").status_code == 403
    assert host.get(f"/api/meetings/{code}").status_code == 200
    assert guest.get(f"/api/meetings/{code}").status_code == 200

    # The public invite lookup still works for the join page, without
    # leaking the passcode or invite token.
    invite = outsider.get(f"/api/meetings/{code}/invite")
    assert invite.status_code == 200
    assert not invite.json().get("passcode")
    assert not invite.json().get("invite_pwd")
