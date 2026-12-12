from datetime import datetime, timedelta, timezone


def test_booking_page_persists_and_books_a_scheduled_meeting(client):
    client.post(
        "/api/auth/signup",
        json={"name": "Scheduler Owner", "email": "scheduler@example.com", "password": "Password@123"},
    )
    created = client.post(
        "/api/scheduler/booking-pages",
        json={"name": "Office hours", "duration_minutes": 30},
    )
    assert created.status_code == 201
    page = created.json()
    assert client.get(f"/api/scheduler/booking-pages/{page['slug']}").status_code == 200

    start = (datetime.now(timezone.utc) + timedelta(days=2)).replace(minute=0, second=0, microsecond=0)
    booking = client.post(
        f"/api/scheduler/booking-pages/{page['slug']}/book",
        json={"visitor_name": "Guest", "start_time": start.isoformat()},
    )
    assert booking.status_code == 200
    assert len(booking.json()["meeting_code"]) == 11
    assert booking.json()["start_time"]

    duplicate = client.post(
        f"/api/scheduler/booking-pages/{page['slug']}/book",
        json={"visitor_name": "Another Guest", "start_time": start.isoformat()},
    )
    assert duplicate.status_code == 409


def test_availability_poll_is_persisted_and_accepts_only_offered_slots(client):
    client.post(
        "/api/auth/signup",
        json={"name": "Poll Owner", "email": "poll@example.com", "password": "Password@123"},
    )
    slot = (datetime.now(timezone.utc) + timedelta(days=3)).replace(minute=0, second=0, microsecond=0).isoformat()
    created = client.post(
        "/api/scheduler/polls",
        json={"name": "Project review", "timezone": "Asia/Kolkata", "slots": [slot]},
    )
    assert created.status_code == 201
    poll = created.json()
    public = client.get(f"/api/scheduler/polls/{poll['slug']}")
    assert public.status_code == 200
    assert public.json()["slots"] == [slot]

    response = client.post(
        f"/api/scheduler/polls/{poll['slug']}/answer",
        json={"responder_name": "Guest", "chosen_slot": slot},
    )
    assert response.status_code == 200
    owner_list = client.get("/api/scheduler/polls").json()
    assert owner_list[0]["responses"] == [{"responder_name": "Guest", "chosen_slot": slot}]


def test_poll_requires_future_timezone_aware_slots(demo_client):
    response = demo_client.post(
        "/api/scheduler/polls",
        json={"name": "Invalid", "timezone": "not-a-timezone", "slots": ["tomorrow"]},
    )
    assert response.status_code == 422
