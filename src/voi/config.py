"""All runtime configuration, read from environment variables (prefix `VOI_`) or `.env`."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="VOI_", env_file=".env", extra="ignore")

    env: Literal["dev", "test", "prod"] = "dev"

    # Storage
    database_url: str = "sqlite+aiosqlite:///./data/voi.db"
    media_dir: Path = Path("data/media")
    redis_url: str | None = Field(
        default=None, description="Enables multi-instance realtime, presence and rate limits"
    )
    auto_migrate: bool = Field(default=True, description="Run Alembic migrations at startup")

    # Limits
    max_upload_mb: int = 8
    max_file_mb: int = Field(default=25, description="Largest chat attachment (voice, video, document)")
    gif_provider: Literal["klipy", "giphy"] = Field(default="klipy", description="GIF search provider")
    gif_key: str | None = Field(
        default=None, description="API key for GIF search (KLIPY or GIPHY); unset = off"
    )
    push_contact: str = Field(
        default="mailto:admin@localhost", description="Contact sent to push services (VAPID subject)"
    )
    session_days: int = 90
    max_item_bytes: int = 64_000
    fx_url: str | None = Field(
        default="https://api.frankfurter.dev/v1/latest",
        description="Exchange-rate API (ECB rates via Frankfurter). Empty = off; enter rates by hand.",
    )

    # HTTP
    host: str = "0.0.0.0"
    port: int = 8000
    cert: Path | None = None
    key: Path | None = None
    cookie_secure: bool | None = Field(default=None, description="None = follow request scheme")
    forwarded_allow_ips: str = "*"

    # Logging
    log_level: str = "INFO"
    log_json: bool = False

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()
