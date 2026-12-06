"""All runtime configuration, read from environment variables (prefix `MEOWFEE_`) or `.env`."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="MEOWFEE_", env_file=".env", extra="ignore")

    env: Literal["dev", "test", "prod"] = "dev"

    # Storage
    database_url: str = "sqlite+aiosqlite:///./data/meowfee.db"
    media_dir: Path = Path("data/media")
    redis_url: str | None = Field(
        default=None, description="Enables multi-instance realtime, presence and rate limits"
    )
    auto_migrate: bool = Field(default=True, description="Run Alembic migrations at startup")

    # Limits
    max_upload_mb: int = 8
    max_file_mb: int = Field(default=25, description="Largest chat attachment (voice, document)")
    max_video_mb: int = Field(
        default=100,
        description="Largest video (community posts and stories, Photos, chat). Keep the proxy's body limit above it",
    )
    gif_provider: Literal["klipy", "giphy"] = Field(default="klipy", description="GIF search provider")
    gif_key: str | None = Field(
        default=None, description="API key for GIF search (KLIPY or GIPHY); unset = off"
    )
    anthropic_api_key: str | None = Field(
        default=None,
        description="Claude API key for photo analysis (meal calories, pet from a photo); unset = off",
    )
    anthropic_model: str = Field(default="claude-opus-5-5", description="Claude model for photo analysis")
    push_contact: str = Field(
        default="mailto:admin@localhost", description="Contact sent to push services (VAPID subject)"
    )
    fcm_credentials: Path | None = Field(
        default=None,
        description="Firebase service-account key (JSON file) for notifications in the Android app. Unset = off",
    )
    session_days: int = 90
    max_item_bytes: int = 64_000
    fx_url: str | None = Field(
        default="https://api.frankfurter.dev/v1/latest",
        description="Exchange-rate API (ECB rates via Frankfurter). Empty = off; enter rates by hand.",
    )
    market_url: str | None = Field(
        default="https://query1.finance.yahoo.com",
        description="Live prices for shares, indices, currencies, gold and crypto (Yahoo Finance). Empty = off.",
    )
    tz_offset_hours: float = Field(
        default=8,
        description="Hours ahead of UTC for scheduled things like the Sunday money check-in (Malaysia/Singapore = 8)",
    )
    rules_feed_url: str | None = Field(
        default=None,
        description="Where meowfee checks for updated tax rules (a JSON file, e.g. in your GitHub repo). Unset = the copy bundled with the app.",
    )
    rules_feed_token: str | None = Field(
        default=None,
        description="Read-only token for a private rules file (sent as a Bearer token). Keep it in .env.",
    )

    # Media tool (download from a link, convert files): temporary files, one job at a time
    media_tool: bool = Field(default=True, description="Turn the Media tool (download and convert) on or off")
    media_max_mb: int = Field(
        default=300, description="Largest download, upload and result of a media job (MB)"
    )
    media_max_video_min: int = Field(default=60, description="Longest video the Media tool accepts (minutes)")
    media_max_audio_min: int = Field(
        default=180, description="Longest audio the Media tool accepts (minutes)"
    )
    media_timeout_min: int = Field(default=15, description="A media job is stopped after this many minutes")
    media_ttl_min: int = Field(
        default=60, description="Finished media jobs and their files are deleted after this long"
    )
    media_jobs_per_hour: int = Field(default=10, description="Media jobs each person may start per hour")
    media_unlock_tries_per_file: int = Field(
        default=5, description="Wrong passwords allowed per uploaded file per hour (Unlock)"
    )
    media_unlock_wrong_per_hour: int = Field(
        default=20, description="Wrong passwords allowed per person per hour (Unlock)"
    )

    # Sign-up and the Android app
    registration: Literal["open", "code", "closed"] = Field(
        default="open",
        description="Who may sign up: open (anyone who reaches meowfee), code (MEOWFEE_REGISTRATION_CODE) or closed",
    )
    registration_code: str | None = Field(
        default=None, description="Invite code needed to sign up when registration=code. Keep it in .env."
    )
    admins: str = Field(
        default="",
        description="Comma-separated usernames who get the admin role (user list, suspend accounts)",
    )
    joins_per_hour: int = Field(
        default=30, description="Partner-code attempts allowed per IP address per hour"
    )
    logins_per_10min: int = Field(
        default=60, description="Sign-in attempts allowed per IP address per 10 minutes (all accounts)"
    )
    api_per_minute: int = Field(
        default=600, description="API requests allowed per IP address per minute (everything)"
    )
    uploads_per_10min: int = Field(
        default=60, description="Uploads (photos, files, voice) per IP address per 10 minutes"
    )
    fetches_per_minute: int = Field(
        default=60,
        description="Requests that make the server fetch the internet (GIFs, link previews, food, weather) per IP per minute",
    )
    signups_per_hour: int = Field(default=5, description="New accounts allowed per IP address per hour")
    email_capture_domain: str = Field(
        default="",
        description="Domain whose email is routed to POST /hooks/email (Cloudflare Email Routing worker): "
        "people forward bank alerts to <their token>@<domain>. Empty: no email address is offered",
    )
    email_hook_secret: str = Field(
        default="", description="Shared secret the email worker sends in x-meowfee-hook"
    )
    github_repo: str = Field(
        default="", description='Approved feedback becomes an issue here for Claude to fix, e.g. "owner/repo"'
    )
    github_token: str = Field(
        default="", description="GitHub token with Issues read/write on github_repo. Keep it in .env."
    )
    mapbox_token: str = Field(
        default="",
        description="Mapbox public token (pk.*): the map uses Mapbox GL with it, Leaflet without. Sent to the app",
    )
    tomtom_key: str = Field(
        default="",
        description="TomTom API key for routes with live traffic. Server only, never sent to the app",
    )
    community: bool = Field(
        default=False,
        description="The community (posts, stories, follows, explore). Off: friends and friend chats still work",
    )
    max_body_kb: int = Field(
        default=1024, description="Largest JSON request body in KB (uploads have their own limits)"
    )
    smtp_host: str | None = Field(
        default=None, description="SMTP server for email (verification, password reset)"
    )
    smtp_port: int = Field(default=587, description="SMTP port: 587 (STARTTLS) or 465 (SSL)")
    smtp_user: str | None = Field(default=None, description="SMTP username")
    smtp_password: str | None = Field(
        default=None, description="SMTP password (e.g. a Gmail app password). Keep it in .env."
    )
    smtp_from: str | None = Field(default=None, description='From address, e.g. "Meowfee <you@gmail.com>"')
    public_url: str | None = Field(
        default=None,
        description="meowfee's public address (e.g. https://meowfee.example.net), for Google/Microsoft sign-in",
    )
    google_client_id: str | None = Field(default=None, description="Google sign-in OAuth client id")
    google_client_secret: str | None = Field(
        default=None, description="Google sign-in OAuth client secret. Keep it in .env."
    )
    microsoft_client_id: str | None = Field(
        default=None, description="Microsoft sign-in (Entra app) client id"
    )
    microsoft_client_secret: str | None = Field(
        default=None, description="Microsoft sign-in client secret. Keep it in .env."
    )
    # Search inside a room (YouTube, Spotify, SoundCloud), asked by the server
    youtube_search_instances: str = Field(
        default="https://inv.nadeko.net,https://invidious.nerdvpn.de,https://yewtu.be,"
        "piped:https://pipedapi.kavin.rocks",
        description="Public Invidious instances (or piped:<Piped API URL>) tried in order for YouTube "
        "search when no YouTube API key is set. Empty: YouTube search only with a key",
    )
    youtube_api_key: str | None = Field(
        default=None,
        description="Optional free YouTube Data API key: steadier YouTube search than the instances",
    )
    spotify_client_id: str | None = Field(
        default=None, description="Spotify app client id (client credentials) for Spotify search in rooms"
    )
    spotify_client_secret: str | None = Field(
        default=None, description="Spotify app client secret. Keep it in .env."
    )
    soundcloud_client_id: str | None = Field(
        default=None, description="SoundCloud app client id (client credentials) for SoundCloud search"
    )
    soundcloud_client_secret: str | None = Field(
        default=None, description="SoundCloud app client secret. Keep it in .env."
    )
    android_package: str | None = Field(
        default="com.meowfee.app",
        description="Android app id for /.well-known/assetlinks.json (links to meowfee open in the app)",
    )
    android_cert_sha256: str | None = Field(
        default="BC:40:E6:3E:0C:F7:D7:1A:DA:A6:C2:D9:A6:C1:6A:81:6F:EF:66:2E:DB:E4:26:E0:F0:5E:C5:DA:1F:1A:93:1E",
        description="Comma-separated SHA-256 fingerprints of the Android signing certificate(s)",
    )
    native_origins: str = Field(
        default="https://localhost,capacitor://localhost",
        description="Origins of the Android/iOS app's WebView (Capacitor). They may call the API with the "
        "session cookie (CORS), and sign-ins from them get a SameSite=None cookie",
    )
    min_native_version: str = Field(
        default="0",
        validation_alias=AliasChoices("MEOWFEE_MIN_NATIVE_VERSION", "MIN_NATIVE_VERSION"),
        description="Oldest Android app version that still works (e.g. 1.20). Older apps ask to be updated",
    )
    native_download_url: str = Field(
        default="https://meowfee.com/download/meowfee.apk",
        validation_alias=AliasChoices("MEOWFEE_NATIVE_DOWNLOAD_URL", "NATIVE_DOWNLOAD_URL"),
        description="Where a too-old Android app sends people to get the new one (store page or release)",
    )
    native_latest_file: str = Field(
        default="/srv/downloads/latest.json",
        validation_alias=AliasChoices("MEOWFEE_NATIVE_LATEST_FILE", "NATIVE_LATEST_FILE"),
        description="The newest Android release (latest.json, kept by scripts/autodeploy.sh sync_apk). "
        "Apps older than it offer the update",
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

    @property
    def native_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.native_origins.split(",") if o.strip()]


@lru_cache
def _legacy_env() -> None:
    """Settings named before the renames (VOI_*, then KOPIMEW_*) still apply: copied to MEOWFEE_*."""
    import os

    for prefix in ("KOPIMEW_", "VOI_"):  # newer name wins if both are set
        for k, v in list(os.environ.items()):
            if k.startswith(prefix) and "MEOWFEE_" + k[len(prefix) :] not in os.environ:
                os.environ["MEOWFEE_" + k[len(prefix) :]] = v


_legacy_env()


def get_settings() -> Settings:
    return Settings()
