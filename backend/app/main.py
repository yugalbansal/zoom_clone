from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.core.config import Settings, get_settings
from app.db.database import Base, SessionLocal, engine
from app.db.migrations import backfill_personal_codes, run_migrations
from app.db.seed import seed_if_empty
from app.routers import auth, meetings, rtc, scheduler, signaling, users, workspace

# Importing models registers every table on Base.metadata before create_all.
from app import models  # noqa: F401

_WEAK_SECRETS = {
    "",
    "dev-only-secret-change-in-production",
    "change-me-in-production",
    "change-me",
    "secret",
    "test-secret",
}

# Largest request body the API accepts. Notes/transcripts are the biggest
# legitimate payloads and are capped well below this by their schemas.
MAX_BODY_BYTES = 1_000_000

_MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def validate_settings(settings: Settings) -> None:
    """Refuse to start with configuration that would silently weaken
    authentication, in every environment (not just production): a known
    or short JWT secret lets anyone forge a session for any user id."""
    if settings.jwt_secret in _WEAK_SECRETS or len(settings.jwt_secret) < 32:
        raise RuntimeError(
            "JWT_SECRET must be set to a random value of at least 32 "
            "characters. Refusing to start with a known or short secret."
        )
    if "*" in settings.cors_origins:
        raise RuntimeError(
            "FRONTEND_ORIGINS must list explicit origins: '*' with "
            "credentialed CORS would reflect any site."
        )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    validate_settings(settings)
    run_migrations(engine)
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        seed_if_empty(db)
        backfill_personal_codes(db)
        # Rooms are in-memory: a restart strands "live" meetings whose
        # host never returned. End the stale ones so dashboards stop
        # offering Join on meetings nobody is in.
        from app.services.meetings import reconcile_stale_live_meetings

        reconcile_stale_live_meetings(db)
    yield


settings = get_settings()
_is_production = settings.app_env == "production"
app = FastAPI(
    title="Zoom Clone API",
    lifespan=lifespan,
    # The interactive schema is a development convenience; production
    # does not publish its API surface to unauthenticated visitors.
    docs_url=None if _is_production else "/docs",
    redoc_url=None if _is_production else "/redoc",
    openapi_url=None if _is_production else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,  # required for the httpOnly auth cookie
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


def _request_origin(request: Request) -> str | None:
    """Origin of a browser request, from Origin or Referer."""
    origin = request.headers.get("origin")
    if origin:
        return origin
    referer = request.headers.get("referer")
    if referer:
        parts = urlsplit(referer)
        if parts.scheme and parts.netloc:
            return f"{parts.scheme}://{parts.netloc}"
    return None


@app.middleware("http")
async def guard_requests(request: Request, call_next) -> Response:
    # CSRF: cookie authentication is ambient, and the production cookie
    # is SameSite=None, so a cross-site "simple" POST would otherwise
    # ride the victim's session (CORS only blocks reading the reply).
    # Browsers always send Origin on such requests; reject unknown ones.
    if request.method in _MUTATING_METHODS:
        origin = _request_origin(request)
        if origin is not None and origin not in settings.cors_origins:
            return JSONResponse(
                {"detail": "Cross-site request blocked"}, status_code=403
            )
        content_length = request.headers.get("content-length")
        if content_length and content_length.isdigit() and int(content_length) > MAX_BODY_BYTES:
            return JSONResponse(
                {"detail": "Request body too large"}, status_code=413
            )
    response: Response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if request.url.path.startswith(("/api/auth", "/api/meetings", "/api/rtc")):
        # Responses here can carry tokens or passcodes; keep them out of
        # shared caches and the browser's back-forward cache.
        response.headers["Cache-Control"] = "no-store"
    if settings.effective_cookie_secure:
        response.headers["Strict-Transport-Security"] = (
            "max-age=31536000; includeSubDomains"
        )
    return response


app.include_router(auth.router)
app.include_router(users.router)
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
