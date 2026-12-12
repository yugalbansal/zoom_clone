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
    # many campus or office networks cannot. Configure ONE provider:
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
