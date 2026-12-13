from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime config, all overridable through environment variables."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"
    database_url: str = "sqlite:///./zoom_clone.db"
    jwt_secret: str = "dev-only-secret-change-in-production"
    jwt_expire_days: int = 7
    # Comma-separated list, e.g. "http://localhost:3000,https://app.vercel.app".
    # Explicit origins are required because CORS credentials cannot use "*".
    frontend_origins: str = "http://localhost:3000"
    # Locally the frontend and backend are same-site enough for "lax".
    # In production (Vercel + Railway) set COOKIE_SAMESITE=none and
    # COOKIE_SECURE=true, otherwise the browser drops the cookie.
    cookie_samesite: str = "lax"
    cookie_secure: bool = False
    # How many proxies in front of this process append to
    # X-Forwarded-For (Railway's edge: 1). Zero means the header is
    # ignored entirely, so clients cannot spoof their rate-limit key.
    trusted_proxy_count: int = 0
    # TURN relay for WebRTC. Without one, video and audio only connect when
    # both browsers can reach each other directly; phones on mobile data and
    # many campus or office networks cannot. Providers combine: every
    # configured provider's servers are offered to browsers, so a network
    # that blocks one provider's ports can still use another's:
    #   Cloudflare Realtime TURN: CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN
    #   Metered.ca:               METERED_TURN_DOMAIN + METERED_TURN_API_KEY
    #   Own coturn (REST auth):   TURN_URLS + TURN_SECRET
    #   Static credentials:       TURN_URLS + TURN_USERNAME + TURN_CREDENTIAL
    cloudflare_turn_key_id: str = ""
    cloudflare_turn_api_token: str = ""
    metered_turn_domain: str = ""
    metered_turn_api_key: str = ""
    turn_urls: str = ""
    turn_secret: str = ""
    turn_username: str = ""
    turn_credential: str = ""
    # Seconds of warning before breakout rooms return everyone to the
    # main session (Zoom counts down from 60).
    breakout_close_seconds: float = 60.0
    # How long a dropped (not deliberately left) participant may
    # reconnect to a locked meeting before the lock applies to them.
    reconnect_grace_seconds: float = 120.0
    # Liveness and idle-meeting policy, mirroring Zoom: the server
    # pings every ws_ping_seconds; a peer silent for ws_silence_seconds
    # counts as dropped. A meeting with no activity for
    # idle_warn_seconds gets a countdown of idle_countdown_seconds
    # before it ends; one person left alone (after at least two were
    # admitted) ends it after single_participant_seconds with a
    # warning single_warn_seconds ahead; no meeting runs past
    # max_meeting_seconds (warning max_warn_seconds ahead).
    ws_ping_seconds: float = 25.0
    ws_silence_seconds: float = 90.0
    idle_warn_seconds: float = 3300.0
    idle_countdown_seconds: float = 300.0
    single_participant_seconds: float = 2400.0
    single_warn_seconds: float = 300.0
    max_meeting_seconds: float = 108000.0
    max_warn_seconds: float = 600.0
    idle_check_seconds: float = 5.0
    # Monthly TURN relay allowance shown next to the usage estimate
    # (ExpressTURN's free plan is 1,000 GB/month).
    turn_allowance_gb: float = 1000.0
    # LiveKit SFU (media plane). When all three are set, the backend
    # mints room tokens and enforces host controls through the
    # LiveKit RoomService API, and the frontend (built with
    # NEXT_PUBLIC_LIVEKIT_URL set to the same URL) routes media
    # through the SFU instead of the peer-to-peer mesh. Unset keeps
    # the mesh engine, which suits small meetings.
    #   LiveKit Cloud: wss://<project>.livekit.cloud + project keys
    #   Self-hosted:   ws(s)://<host>:7880 + keys from livekit.yaml
    livekit_url: str = ""
    livekit_api_key: str = ""
    livekit_api_secret: str = ""

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.frontend_origins.split(",") if origin.strip()]

    @property
    def effective_cookie_secure(self) -> bool:
        """Secure cookies in production, and whenever SameSite=None
        (browsers reject SameSite=None without Secure anyway)."""
        return (
            self.cookie_secure
            or self.app_env == "production"
            or self.cookie_samesite.lower() == "none"
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
