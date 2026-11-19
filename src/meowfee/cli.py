"""Command line: `meowfee serve` (default), `meowfee migrate` and `meowfee mail-test`."""

from __future__ import annotations

import argparse
import asyncio

from meowfee.config import get_settings


def main(argv: list[str] | None = None) -> None:
    settings = get_settings()
    ap = argparse.ArgumentParser(prog="meowfee", description="meowfee — a private app for two")
    sub = ap.add_subparsers(dest="cmd")
    serve = sub.add_parser("serve", help="run the web server (default)")
    serve.add_argument("--host", default=settings.host)
    serve.add_argument("--port", type=int, default=settings.port)
    serve.add_argument("--cert", default=settings.cert, help="TLS certificate (phones need HTTPS)")
    serve.add_argument("--key", default=settings.key)
    serve.add_argument("--workers", type=int, default=1, help=">1 needs MEOWFEE_REDIS_URL")
    serve.add_argument("--reload", action="store_true", help="restart on code changes (dev)")
    sub.add_parser("migrate", help="apply database migrations and exit")
    mt = sub.add_parser(
        "mail-test", help="send a test email with the server's SMTP settings and show exactly what happens"
    )
    mt.add_argument("to", help="where to send it")
    args = ap.parse_args(argv)

    if args.cmd == "mail-test":
        raise SystemExit(mail_test(settings, args.to))

    if args.cmd == "migrate":
        from meowfee.db import Database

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
        ap.error("--workers > 1 needs MEOWFEE_REDIS_URL so the workers can share live events")
    cert, key = getattr(args, "cert", settings.cert), getattr(args, "key", settings.key)
    uvicorn.run(
        "meowfee.app:create_app",
        factory=True,
        host=host,
        port=port,
        workers=workers,
        reload=getattr(args, "reload", False),
        proxy_headers=True,
        forwarded_allow_ips=settings.forwarded_allow_ips,
        ssl_certfile=str(cert) if cert and key else None,
        ssl_keyfile=str(key) if cert and key else None,
        log_config=None,  # ours, from meowfee.core.logging
        ws_max_size=256 * 1024,
    )


def mail_test(settings, to: str) -> int:
    """Send one email and print the settings in use (password hidden) and the SMTP server's
    exact answer: the app itself only ever says "couldn't send", to keep details private."""
    import smtplib
    from email.utils import parseaddr

    from meowfee.services.mail import _deliver_sync, configured

    sender = settings.smtp_from or settings.smtp_user
    print(f"SMTP host:  {settings.smtp_host}:{settings.smtp_port}")
    print(f"Login:      {settings.smtp_user}")
    print(
        f"Password:   {'set (' + str(len((settings.smtp_password or '').replace(' ', ''))) + ' characters)' if settings.smtp_password else 'NOT SET'}"
    )
    print(f"From:       {sender}")
    if not configured(settings):
        print(
            "\nNot configured: MEOWFEE_SMTP_HOST, MEOWFEE_SMTP_USER and MEOWFEE_SMTP_PASSWORD are all needed."
        )
        print("If you just edited .env: recreate the app so it reads it (docker restart doesn't).")
        return 1
    login, frm = parseaddr(settings.smtp_user or "")[1].lower(), parseaddr(sender or "")[1].lower()
    if (
        "gmail.com" in (settings.smtp_host or "")
        and not login.endswith(("@gmail.com", "@googlemail.com"))
        and "@" in login
    ):
        print(f"\nNote: with Gmail the login must be the Gmail address itself, not {login}.")
    try:
        _deliver_sync(
            settings,
            to,
            "Meowfee test email",
            "If you can read this, Meowfee's email works.",
            "<p>If you can read this, Meowfee's email works.</p>",
        )
    except smtplib.SMTPAuthenticationError as e:
        print(f"\nLogin refused: {e.smtp_code} {e.smtp_error.decode(errors='replace')}")
        print(
            "Check MEOWFEE_SMTP_USER is the Gmail address and MEOWFEE_SMTP_PASSWORD is an app password for that account."
        )
        return 1
    except Exception as e:
        print(f"\nFailed: {type(e).__name__}: {e}")
        return 1
    print(f"\nSent to {to}.")
    if frm and frm != login and "gmail.com" in (settings.smtp_host or ""):
        print(f'Gmail sends it as {frm} only if that address is a verified "Send mail as" alias of {login};')
        print(f"otherwise the email arrives from {login}. Check the From line of the email you get.")
    return 0
