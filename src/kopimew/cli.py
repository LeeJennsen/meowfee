"""Command line: `kopimew serve` (default) and `kopimew migrate`."""

from __future__ import annotations

import argparse
import asyncio

from kopimew.config import get_settings


def main(argv: list[str] | None = None) -> None:
    settings = get_settings()
    ap = argparse.ArgumentParser(prog="kopimew", description="kopimew — a private app for two")
    sub = ap.add_subparsers(dest="cmd")
    serve = sub.add_parser("serve", help="run the web server (default)")
    serve.add_argument("--host", default=settings.host)
    serve.add_argument("--port", type=int, default=settings.port)
    serve.add_argument("--cert", default=settings.cert, help="TLS certificate (phones need HTTPS)")
    serve.add_argument("--key", default=settings.key)
    serve.add_argument("--workers", type=int, default=1, help=">1 needs KOPIMEW_REDIS_URL")
    serve.add_argument("--reload", action="store_true", help="restart on code changes (dev)")
    sub.add_parser("migrate", help="apply database migrations and exit")
    args = ap.parse_args(argv)

    if args.cmd == "migrate":
        from kopimew.db import Database

        async def run() -> None:
            db = Database(settings.database_url)
            await db.migrate()
            await db.dispose()

        asyncio.run(run())
        return

    import uvicorn

    host = getattr(args, "host", settings.host)
    port = getattr(args, "port", settings.port)
    workers = getattr(args, "workers", 1)
    if workers > 1 and not settings.redis_url:
        ap.error("--workers > 1 needs KOPIMEW_REDIS_URL so the workers can share live events")
    cert, key = getattr(args, "cert", settings.cert), getattr(args, "key", settings.key)
    uvicorn.run(
        "kopimew.app:create_app",
        factory=True,
        host=host,
        port=port,
        workers=workers,
        reload=getattr(args, "reload", False),
        proxy_headers=True,
        forwarded_allow_ips=settings.forwarded_allow_ips,
        ssl_certfile=str(cert) if cert and key else None,
        ssl_keyfile=str(key) if cert and key else None,
        log_config=None,  # ours, from kopimew.core.logging
        ws_max_size=256 * 1024,
    )
