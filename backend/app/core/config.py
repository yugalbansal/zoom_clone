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

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.frontend_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
