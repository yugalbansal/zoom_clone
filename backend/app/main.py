from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.core.config import get_settings
from app.db.database import Base, SessionLocal, engine
from app.db.migrations import backfill_personal_codes, run_migrations
from app.db.seed import seed_if_empty
from app.routers import auth, meetings, rtc, scheduler, signaling, workspace

# Importing models registers every table on Base.metadata before create_all.
from app import models  # noqa: F401

_WEAK_SECRETS = {
    "",
    "dev-only-secret-change-in-production",
    "change-me-in-production",
    "change-me",
    "secret",
}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    if settings.app_env == "production" and settings.jwt_secret in _WEAK_SECRETS:
        raise RuntimeError(
            "JWT_SECRET must be set to a long random value in production "
            "(APP_ENV=production). Refusing to start with the dev placeholder."
        )
    run_migrations(engine)
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        seed_if_empty(db)
        backfill_personal_codes(db)
    yield


app = FastAPI(title="Zoom Clone API", lifespan=lifespan)

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,  # required for the httpOnly auth cookie
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next) -> Response:
    response: Response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    if settings.cookie_secure:
        response.headers["Strict-Transport-Security"] = (
            "max-age=31536000; includeSubDomains"
        )
    return response


app.include_router(auth.router)
app.include_router(meetings.router)
app.include_router(signaling.router)
app.include_router(workspace.router)
app.include_router(scheduler.router)
app.include_router(rtc.router)


@app.api_route("/api/health", methods=["GET", "HEAD"])
def health() -> dict:
    """Liveness + database check, also used by the keep-alive pinger.

    Running a real query proves the SQLite file on the volume is readable,
    not just that the process is up.
    """
    with SessionLocal() as db:
        db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}
