"""Link previews (title, description, site name) for links in chat.

Fetching arbitrary URLs from a server is risky (SSRF), so this:
* only allows http/https on ports 80 and 443
* resolves the host itself and refuses private, loopback, link-local and other
  non-public addresses, then connects to that exact address (so DNS can't
  switch it to an internal one between the check and the request)
* follows at most 3 redirects, checking each one again
* reads at most 512 KB of HTML, with a 5 second timeout
* returns text only (no images are fetched or proxied)
"""

from __future__ import annotations

import asyncio
import http.client
import ipaddress
import socket
import ssl
import time
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urljoin, urlsplit

MAX_BYTES = 512 * 1024
TIMEOUT = 5
_cache: dict[str, tuple[float, dict[str, Any] | None]] = {}


class PreviewError(ValueError):
    pass


def _public_ip(host: str, port: int) -> str:
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global or ip.is_multicast:
            raise PreviewError("That address isn't public")
    return infos[0][4][0]


class _Pinned(http.client.HTTPSConnection):
    """HTTPS to a fixed IP while still verifying the certificate for the host name."""

    def __init__(self, host: str, ip: str, port: int):
        super().__init__(host, port, timeout=TIMEOUT, context=ssl.create_default_context())
        self._ip = ip

    def connect(self) -> None:
        sock = socket.create_connection((self._ip, self.port), TIMEOUT)
        self.sock = self._context.wrap_socket(sock, server_hostname=self.host)


class _PinnedHTTP(http.client.HTTPConnection):
    def __init__(self, host: str, ip: str, port: int):
        super().__init__(host, port, timeout=TIMEOUT)
        self._ip = ip

    def connect(self) -> None:
        self.sock = socket.create_connection((self._ip, self.port), TIMEOUT)


class _Meta(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.meta: dict[str, str] = {}
        self._in_title = False
        self.title = ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "meta":
            key = (a.get("property") or a.get("name") or "").lower()
            if key in (
                "og:title",
                "og:description",
                "og:site_name",
                "twitter:title",
                "twitter:description",
                "description",
            ):
                self.meta.setdefault(key, a.get("content", "").strip())
        elif tag == "title":
            self._in_title = True

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title and len(self.title) < 300:
            self.title += data


def safe_get(
    url: str,
    *,
    max_bytes: int = MAX_BYTES,
    accept: str = "text/html",
    allow_host=None,
    headers: dict[str, str] | None = None,
) -> tuple[str, str, bytes]:
    """GET a public URL safely: (final url, content type, body).

    Every hop is checked: http(s) on 80/443 only, public IPs only (pinned so
    DNS can't switch), at most 3 redirects, `allow_host(host)` if given."""
    for _ in range(4):
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise PreviewError("Only web links")
        if allow_host and not allow_host(parts.hostname):
            raise PreviewError("That host isn't allowed")
        port = parts.port or (443 if parts.scheme == "https" else 80)
        if port not in (80, 443):
            raise PreviewError("Unusual port")
        ip = _public_ip(parts.hostname, port)
        conn = (_Pinned if parts.scheme == "https" else _PinnedHTTP)(parts.hostname, ip, port)
        path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        try:
            conn.request(
                "GET",
                path,
                headers={
                    "User-Agent": "meowfee/1.0",
                    "Accept": accept,
                    "Accept-Language": "en",
                    **(headers or {}),
                },
            )
            resp = conn.getresponse()
            if resp.status in (301, 302, 303, 307, 308) and resp.getheader("Location"):
                url = urljoin(url, resp.getheader("Location"))
                continue
            if resp.status != 200:
                raise PreviewError(f"HTTP {resp.status}")
            length = int(resp.getheader("Content-Length") or 0)
            if length > max_bytes and accept != "text/html":
                raise PreviewError("Too large")
            body = resp.read(max_bytes + 1)
            if len(body) > max_bytes and accept != "text/html":
                raise PreviewError("Too large")
            return url, (resp.getheader("Content-Type") or "").split(";")[0].strip().lower(), body[:max_bytes]
        finally:
            conn.close()
    raise PreviewError("Too many redirects")


def _fetch(url: str) -> dict[str, Any]:
    final, ctype, raw = safe_get(url)
    if ctype != "text/html":
        raise PreviewError("No preview")
    p = _Meta()
    p.feed(raw.decode("utf-8", "replace"))
    m = p.meta
    title = (m.get("og:title") or m.get("twitter:title") or p.title).strip()
    desc = (m.get("og:description") or m.get("twitter:description") or m.get("description") or "").strip()
    if not title:
        raise PreviewError("No preview")
    return {
        "url": final,
        "title": " ".join(title.split())[:200],
        "description": " ".join(desc.split())[:300],
        "site": (m.get("og:site_name") or urlsplit(final).hostname or "")[:80],
    }


async def preview(url: str) -> dict[str, Any] | None:
    hit = _cache.get(url)
    if hit and time.time() - hit[0] < 3600:
        return hit[1]
    try:
        data = await asyncio.wait_for(asyncio.to_thread(_fetch, url), TIMEOUT * 3)
        data["url"] = url  # the link as typed, so the message can match it
    except Exception:
        data = None
    _cache[url] = (time.time(), data)
    if len(_cache) > 2000:
        _cache.clear()
    return data
