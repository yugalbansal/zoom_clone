import os
import tempfile

# Point the app at a throwaway database before importing it, so tests
# never touch a developer's real zoom_clone.db.
_tmp_dir = tempfile.mkdtemp(prefix="zoom-clone-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_dir}/test.db"
os.environ["JWT_SECRET"] = "test-secret-with-at-least-32-characters"
os.environ["APP_ENV"] = "development"

import pytest
from fastapi.testclient import TestClient

from app.db.database import Base, SessionLocal, engine
from app.db.seed import seed_if_empty
from app.main import app


@pytest.fixture(autouse=True)
def reset_rate_limits():
    # The limiter is intentionally process local; isolate independent test
    # cases so one test's login attempts do not exhaust another's bucket.
    from app.core import ratelimit, security
    from app.core.config import get_settings
    from app.services import signaling

    ratelimit._hits.clear()
    security._revoked_tokens.clear()
    signaling.registry._rooms.clear()
    signaling.registry._removed.clear()
    # Heartbeat pings would land inside other tests' strict message
    # sequences; keep them out of the way except in the idle-policy
    # tests, which shorten the timers themselves.
    settings = get_settings()
    original_ping = settings.ws_ping_seconds
    settings.ws_ping_seconds = 3600
    yield
    settings.ws_ping_seconds = original_ping
    ratelimit._hits.clear()
    security._revoked_tokens.clear()
    signaling.registry._rooms.clear()
    signaling.registry._removed.clear()


@pytest.fixture()
def client():
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        # Start every test from the same seeded state.
        # Children before parents, so foreign keys (enforced) stay valid.
        for table in reversed(Base.metadata.sorted_tables):
            db.execute(table.delete())
        db.commit()
        seed_if_empty(db)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def demo_client(client):
    response = client.post("/api/auth/demo")
    assert response.status_code == 200
    return client
