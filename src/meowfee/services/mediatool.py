"""Media tool: download audio/video from a link (yt-dlp) and convert files (ffmpeg, Pillow, pdf2image).

Ported from the standalone mediatool module. Everything here is synchronous and meant to run in a
worker thread (see mediajobs.py). Differences from the standalone version:

- only known media sites are allowed (an extractor allow-list: never yt-dlp's "generic" extractor),
  and links that point at private/loopback/link-local/reserved addresses are refused (SSRF);
- limits: file size, duration, a deadline, cancellation (progress callbacks raise to stop work);
- file kinds are decided by probing the content, never by the file extension;
- ffmpeg runs as a subprocess (built with ffmpeg-python) so progress can be read and it can be killed.
"""

from __future__ import annotations

import ipaddress
import json
import re
import shutil
import socket
import subprocess
import threading
import time
import zipfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

# ── errors: one family, so callers can catch MediaError for everything ──────────


class MediaError(Exception):
    """Base class for every error this module raises."""

    field: str | None = None


class InvalidURLError(MediaError):
    """The URL is malformed, not http(s), or not an allowed site."""

    field = "url"


class DownloadError(MediaError):
    """The site refused, the link is broken/private/removed, or the network failed."""


class UnsupportedFormatError(MediaError):
    """The input or target format isn't supported, or the pair can't be converted."""


class ConversionError(MediaError):
    """The converter (ffmpeg, poppler, Pillow) failed on this file."""


class MissingDependencyError(MediaError):
    """A required program or Python package isn't installed."""


class LimitError(MediaError):
    """A size, duration or time limit was exceeded."""


class Cancelled(MediaError):
    """The job was deleted while it was running."""


# ── formats ───────────────────────────────────────────────────────────────────

AUDIO = {"mp3", "wav", "flac", "aac", "m4a", "ogg", "opus", "wma"}
VIDEO = {"mp4", "mkv", "webm", "mov", "avi", "flv", "wmv", "m4v"}
IMAGE = {"png", "jpg", "jpeg", "webp", "bmp", "gif", "tiff", "tif"}
DOCUMENT = {"pdf"}
DOWNLOAD_VIDEO = ("mp4", "mkv", "webm", "mov")

# Targets offered in the UI (jpeg is accepted as an alias of jpg, tif of tiff).
TARGETS = {
    "audio": ["mp3", "wav", "flac", "aac", "m4a", "ogg", "opus", "wma"],
    "video": ["mp4", "mkv", "webm", "mov", "avi", "flv", "wmv", "m4v"],
    "image": ["png", "jpg", "webp", "bmp", "gif", "tiff"],
    "document": ["pdf"],
}

# ffmpeg encoder settings per target: good quality, but light enough for a small VM
AUDIO_CODECS: dict[str, dict] = {
    "mp3": {"acodec": "libmp3lame", "audio_bitrate": "320k"},
    "wav": {"acodec": "pcm_s16le"},
    "flac": {"acodec": "flac"},
    "aac": {"acodec": "aac", "audio_bitrate": "256k"},
    "m4a": {"acodec": "aac", "audio_bitrate": "256k"},
    "ogg": {"acodec": "libvorbis", "audio_quality": 7},
    "opus": {"acodec": "libopus", "audio_bitrate": "192k"},
    "wma": {"acodec": "wmav2", "audio_bitrate": "192k"},
}
_H264 = {"vcodec": "libx264", "acodec": "aac", "crf": 23, "preset": "veryfast", "pix_fmt": "yuv420p"}
VIDEO_CODECS: dict[str, dict] = {
    "mp4": {**_H264, "movflags": "+faststart"},
    "m4v": dict(_H264),
    "mov": dict(_H264),
    "mkv": dict(_H264),
    "webm": {
        "vcodec": "libvpx-vp9",
        "acodec": "libopus",
        "crf": 34,
        "video_bitrate": 0,
        "deadline": "realtime",
        "cpu-used": 6,
        "row-mt": 1,
    },
    "avi": {"vcodec": "mpeg4", "acodec": "libmp3lame", "q:v": 4},
    "flv": {"vcodec": "libx264", "acodec": "aac", "preset": "veryfast", "pix_fmt": "yuv420p"},
    "wmv": {"vcodec": "wmv2", "acodec": "wmav2"},
}

# Containers we accept for uploads, by what ffprobe reports. Everything else (HLS and DASH playlists,
# concat lists, SDP, "tty" ...) can make ffmpeg read other files or the network, so it is refused.
ALLOWED_CONTAINERS = {
    "mov", "mp4", "m4a", "3gp", "3g2", "mj2", "matroska", "webm", "avi", "mp3", "wav", "flac", "ogg",
    "aac", "asf", "flv", "mpegts", "mpeg", "ac3", "eac3", "amr", "wv", "ape", "aiff", "caf", "mpegps",
    "opus", "w64", "tta", "au", "dts", "rm", "ivf", "gif", "nut", "oga", "ogv",
}  # fmt: skip
BLOCKED_CONTAINERS = {"hls", "applehttp", "concat", "dash", "sdp", "tty"}

MAX_PDF_PAGES = 60
MAX_IMAGE_PIXELS = 80_000_000
PDF_DPI = 150

# ── what's installed ──────────────────────────────────────────────────────────


def have_ffmpeg() -> bool:
    return bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def have_ytdlp() -> bool:
    try:
        import yt_dlp  # noqa: F401
    except ImportError:
        return False
    return True


def have_pdf() -> bool:
    try:
        import pdf2image  # noqa: F401
    except ImportError:
        return False
    return bool(shutil.which("pdftoppm") and shutil.which("pdfinfo"))


def have_pillow() -> bool:
    try:
        import PIL  # noqa: F401
    except ImportError:
        return False
    return True


def _need_ffmpeg() -> None:
    if not have_ffmpeg():
        raise MissingDependencyError("ffmpeg isn't installed on this server")


def kind_of(ext: str) -> str | None:
    ext = ext.lower().lstrip(".")
    for name, group in (("audio", AUDIO), ("video", VIDEO), ("image", IMAGE), ("document", DOCUMENT)):
        if ext in group:
            return name
    return None


# ── progress / limits plumbing ────────────────────────────────────────────────


def _no_progress(pct: float) -> None:
    return None


def _not_cancelled() -> bool:
    return False


@dataclass
class Guard:
    """Limits and hooks for one job. check() raises when the job must stop."""

    deadline: float  # time.monotonic() value
    max_bytes: int
    max_audio_s: int = 3 * 3600
    max_video_s: int = 3600
    progress: Callable[[float], None] = _no_progress
    cancelled: Callable[[], bool] = _not_cancelled

    def check(self) -> None:
        if self.cancelled():
            raise Cancelled("Cancelled")
        if time.monotonic() > self.deadline:
            raise LimitError("This took too long and was stopped. Try a shorter or smaller file.")


def _mb(n: int) -> str:
    return f"{n / 1024 / 1024:.0f} MB"


# ── 1. downloading from a URL ─────────────────────────────────────────────────

# yt-dlp extractor names (their "key") we allow: single-item pages of well-known media sites.
# Never "generic" or "default": the generic extractor fetches any URL, including http://localhost.
ALLOWED_EXTRACTORS = [
    "Youtube", "YoutubeYtBe", "Soundcloud", "Vimeo", "Dailymotion", "Bandcamp", "Twitter",
    "Instagram", "Facebook", "FacebookReel", "TikTok", "Reddit", "TwitchVod", "TwitchClips",
    "Mixcloud", "BiliBili",
]  # fmt: skip
SITES = ["SoundCloud", "Vimeo", "Bandcamp", "Dailymotion", "Mixcloud", "Reddit", "TikTok", "Instagram",
         "Facebook", "X / Twitter", "Twitch", "Bilibili", "YouTube"]  # fmt: skip
_ALLOWED_RE = [f"^{n}$" for n in ALLOWED_EXTRACTORS]


def _public_ip(ip: str) -> bool:
    try:
        a = ipaddress.ip_address(ip.split("%")[0])
    except ValueError:
        return False
    if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped:
        a = a.ipv4_mapped
    return a.is_global and not a.is_multicast


def check_url(url: str, resolve: Callable[[str], list[str]] | None = None) -> str:
    """Validate a link before yt-dlp sees it. Returns the cleaned URL or raises InvalidURLError."""
    url = (url or "").strip()
    if len(url) > 2000:
        raise InvalidURLError("That link is too long")
    try:
        parsed = urlparse(url)
        host = parsed.hostname
        parsed.port  # noqa: B018  (raises on a bad port)
    except ValueError as e:
        raise InvalidURLError(f"Not a valid web address: {url[:80]!r}") from e
    if parsed.scheme not in ("http", "https") or not host:
        raise InvalidURLError("Please paste a web address that starts with http:// or https://")
    if parsed.username or parsed.password:
        raise InvalidURLError("Links with a username or password aren't allowed")
    host = host.rstrip(".").lower()
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        raise InvalidURLError("That address isn't allowed")
    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        literal = None
    if literal is not None and not _public_ip(host):
        raise InvalidURLError("That address isn't allowed")
    # Only known media sites (decided offline, from the URL pattern alone).
    if not _site_allowed(url):
        raise InvalidURLError("That site isn't supported. Try a link from " + ", ".join(SITES[:5]) + " ...")
    # The host must resolve to public addresses only (all of them, to stop DNS tricks).
    if literal is None:
        try:
            ips = (resolve or _resolve)(host)
        except OSError as e:
            raise InvalidURLError("Couldn't find that website") from e
        if not ips or not all(_public_ip(i) for i in ips):
            raise InvalidURLError("That address isn't allowed")
    return url


def _resolve(host: str) -> list[str]:
    return sorted({i[4][0] for i in socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)})


def _site_allowed(url: str) -> bool:
    try:
        from yt_dlp.extractor import gen_extractor_classes
    except ImportError as e:
        raise MissingDependencyError("yt-dlp isn't installed on this server") from e
    allowed = set(ALLOWED_EXTRACTORS)
    return any(ie.ie_key() in allowed and ie.suitable(url) for ie in gen_extractor_classes())


def friendly_download_error(msg: str) -> str:
    low = msg.lower()
    if "not a bot" in low or "sign in to confirm" in low:
        return (
            "The site blocked this server (it asked to confirm we're not a bot, which happens a lot "
            "for YouTube from servers). Try a link from another site, such as SoundCloud, Vimeo or Bandcamp."
        )
    if "404" in low or "not found" in low or "does not exist" in low:
        return "That link doesn't exist or was removed."
    if "private" in low or "sign in" in low or "login" in low or "members-only" in low or "premium" in low:
        return "That video is private or needs an account, so it can't be downloaded."
    if "403" in low or "forbidden" in low or "429" in low or "too many requests" in low:
        return "The site refused the request. Try again later, or try another link."
    if "geo" in low or "not available in your country" in low or "region" in low:
        return "That video isn't available from the server's region."
    if "unsupported url" in low or "no suitable extractor" in low:
        return "That site isn't supported."
    return "Couldn't download that link: " + (msg[:200] or "unknown error")


def download(
    url: str,
    mode: Literal["audio", "video"] = "video",
    out_dir: str | Path = "downloads",
    audio_format: str = "mp3",
    video_format: str = "mp4",
    *,
    guard: Guard,
    resolve: Callable[[str], list[str]] | None = None,
) -> tuple[Path, str]:
    """Download the best audio or video from a link (SoundCloud, Vimeo, ...).

    mode="audio": the best audio stream, converted to `audio_format` (needs ffmpeg).
    mode="video": best video (at most 720p, to keep files small) + best audio, merged into `video_format`.
    Returns (saved file, a human title). Raises InvalidURLError, DownloadError, LimitError,
    UnsupportedFormatError or MissingDependencyError.
    """
    url = check_url(url, resolve)
    if mode not in ("audio", "video"):
        raise UnsupportedFormatError(f"mode must be 'audio' or 'video', not {mode!r}")
    if mode == "audio" and audio_format not in AUDIO_CODECS:
        raise UnsupportedFormatError(f"Audio format {audio_format!r} isn't supported")
    if mode == "video" and video_format not in DOWNLOAD_VIDEO:
        raise UnsupportedFormatError("Video format must be mp4, mkv, webm or mov")
    try:
        import yt_dlp
    except ImportError as e:
        raise MissingDependencyError("yt-dlp isn't installed on this server") from e
    _need_ffmpeg()  # merging video+audio and extracting audio both use ffmpeg

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    state: dict = {"done": 0, "name": None}
    streams = 2 if mode == "video" else 1

    def hook(d: dict) -> None:
        guard.check()
        got = d.get("downloaded_bytes") or 0
        if got > guard.max_bytes:
            raise LimitError(f"This is larger than the {_mb(guard.max_bytes)} limit.")
        name = d.get("filename")
        if name != state["name"]:
            if state["name"] is not None:
                state["done"] += 1
            state["name"] = name
        total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
        frac = min(1.0, got / total) if total else 0.0
        if d.get("status") == "finished":
            frac = 1.0
        guard.progress(min(95.0, (min(state["done"], streams - 1) + frac) / streams * 95))

    def pp_hook(d: dict) -> None:
        guard.check()
        guard.progress(96.0 if d.get("status") == "started" else 99.0)

    opts: dict = {
        "outtmpl": str(out / "dl.%(ext)s"),
        "noplaylist": True,  # a single item, even if the link is inside a playlist
        "playlist_items": "1",
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "retries": 3,
        "fragment_retries": 3,
        "socket_timeout": 30,
        "max_filesize": guard.max_bytes,
        "progress_hooks": [hook],
        "postprocessor_hooks": [pp_hook],
        # SSRF + hardening: known sites only; no config files, plugins, cookies, extra files or commands
        "allowed_extractors": _ALLOWED_RE,
        "ignoreconfig": True,
        "cachedir": False,
        "cookiefile": None,
        "cookiesfrombrowser": None,
        "writethumbnail": False,
        "writeinfojson": False,
        "writedescription": False,
        "writesubtitles": False,
        "writeautomaticsub": False,
        "writeannotations": False,
        "writecomments": False,
        "embedthumbnail": False,
        "updatetime": False,
        "no_color": True,
        "extractor_retries": 2,
        "postprocessor_args": {"ffmpeg": ["-threads", "2"]},
    }
    if mode == "audio":
        opts["format"] = "bestaudio/best"
        opts["postprocessors"] = [
            {"key": "FFmpegExtractAudio", "preferredcodec": audio_format, "preferredquality": "0"}
        ]
        final_ext = "m4a" if audio_format == "aac" else audio_format
        limit_s = guard.max_audio_s
    else:
        opts["format"] = "bv*[height<=720]+ba/b[height<=720]/bv*+ba/b"
        opts["merge_output_format"] = video_format
        final_ext = video_format
        limit_s = guard.max_video_s

    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
            if info is None:
                raise DownloadError("Nothing could be downloaded from that link")
            if info.get("_type") == "playlist" or info.get("entries"):
                entries = list(info.get("entries") or [])
                if not entries:
                    raise DownloadError("Nothing could be downloaded from that link")
                info = entries[0]
            if info.get("is_live") or info.get("live_status") in ("is_live", "is_upcoming"):
                raise DownloadError("Live streams can't be downloaded.")
            duration = info.get("duration")
            if duration and duration > limit_s:
                raise LimitError(
                    f"That is {int(duration // 60)} minutes long. The limit is {limit_s // 60} minutes "
                    f"for {mode}."
                )
            guard.check()
            info = ydl.process_ie_result(info, download=True)
            title = str((info or {}).get("title") or "download")
    except MediaError:
        raise
    except yt_dlp.utils.DownloadError as e:
        # an error we raised inside a hook comes wrapped by yt-dlp: unwrap it
        inner = getattr(e, "exc_info", None)
        if inner and isinstance(inner[1], MediaError):
            raise inner[1] from None
        raise DownloadError(friendly_download_error(str(e).replace("ERROR: ", "").strip())) from e
    except OSError as e:
        raise DownloadError("Couldn't save the file on the server") from e

    saved = out / f"dl.{final_ext}"
    if not saved.exists():
        left = sorted(p for p in out.glob("dl.*") if p.suffix not in (".part", ".ytdl"))
        if not left:
            raise DownloadError("The download finished but the file wasn't found")
        saved = left[0]
    for p in out.iterdir():  # drop leftovers (the video-only/audio-only parts)
        if p != saved:
            p.unlink(missing_ok=True)
    if saved.stat().st_size > guard.max_bytes:
        saved.unlink(missing_ok=True)
        raise LimitError(f"The result is larger than the {_mb(guard.max_bytes)} limit.")
    return saved, title


# ── 2. converting local files ─────────────────────────────────────────────────

SAFE_NAME = re.compile(r"[^\w\s.()\-\[\]]+", re.UNICODE)


def clean_name(name: str, fallback: str = "file") -> str:
    """A safe file name stem: no paths, no control or odd characters, bounded length."""
    stem = Path(str(name).replace("\\", "/")).name
    stem = re.sub(r"\s+", " ", SAFE_NAME.sub("", stem)).strip(" .")
    return stem[:100] or fallback


def probe(path: Path, timeout: int = 30) -> dict:
    """ffprobe the file (plain files only: no network). Raises ConversionError when unreadable."""
    _need_ffmpeg()
    cmd = [
        "ffprobe", "-v", "error", "-protocol_whitelist", "file", "-print_format", "json",
        "-show_format", "-show_streams", str(path),
    ]  # fmt: skip
    try:
        r = subprocess.run(cmd, capture_output=True, timeout=timeout, check=False)  # noqa: S603
    except subprocess.TimeoutExpired as e:
        raise ConversionError("That file took too long to read") from e
    if r.returncode != 0:
        raise ConversionError("That isn't a readable audio, video, image or PDF file")
    try:
        return json.loads(r.stdout or b"{}")
    except ValueError as e:
        raise ConversionError("That isn't a readable audio, video, image or PDF file") from e


def detect_kind(path: Path, probe_data: dict | None = None) -> tuple[str, dict | None]:
    """What a file really is: image, document (PDF), video or audio, plus ffprobe's data if it ran.
    Never looks at the extension."""
    with path.open("rb") as f:
        head = f.read(1024)
    if b"%PDF-" in head:
        return "document", None
    if have_pillow():
        from PIL import Image

        try:
            with Image.open(path) as im:
                if (im.format or "").lower() in ("png", "jpeg", "webp", "bmp", "gif", "tiff"):
                    return "image", None
        except Exception:  # noqa: S110  (not an image: try media next)
            pass
    data = probe_data if probe_data is not None else probe(path)
    names = set((data.get("format") or {}).get("format_name", "").split(","))
    if not names & ALLOWED_CONTAINERS or names & BLOCKED_CONTAINERS:
        raise UnsupportedFormatError("That file type isn't supported")
    streams = data.get("streams") or []
    if any(
        s.get("codec_type") == "video" and s.get("disposition", {}).get("attached_pic") != 1 for s in streams
    ):
        return "video", data
    if any(s.get("codec_type") == "audio" for s in streams):
        return "audio", data
    raise UnsupportedFormatError("That file has no audio or video in it")


def possible_targets(kind: str, source_ext: str = "") -> list[str]:
    """Target formats that make sense for a file of this kind (the UI filters its list with this)."""
    if kind == "video":
        t = TARGETS["audio"] + TARGETS["video"]
    elif kind == "audio":
        t = list(TARGETS["audio"])
    elif kind == "image":
        t = TARGETS["image"] + TARGETS["document"]
    elif kind == "document":
        t = [x for x in TARGETS["image"] if x not in ("gif", "bmp")]
    else:
        t = []
    return [x for x in t if x != normalise_target(source_ext)]


def normalise_target(to: str) -> str:
    to = (to or "").lower().lstrip(".")
    return {"jpeg": "jpg", "tif": "tiff"}.get(to, to)


def convert(
    src: str | Path,
    to: str,
    out_dir: str | Path,
    *,
    stem: str = "file",
    src_ext: str = "",
    guard: Guard,
) -> tuple[Path, str]:
    """Convert a local file to `to` ("mp3", "wav", "png", "pdf" ...). Returns (the one result file, the
    kind of the source). The result is a .zip when a PDF became several images.

    Supports video->audio, audio->audio, video->video, image->image, image->PDF and PDF->image.
    The file's kind is found by looking inside it. Raises UnsupportedFormatError, ConversionError,
    LimitError, MissingDependencyError.
    """
    src = Path(src)
    if not src.is_file():
        raise FileNotFoundError(f"No such file: {src.name}")
    to = normalise_target(to)
    all_targets = {x for g in TARGETS.values() for x in g}
    if to not in all_targets:
        raise UnsupportedFormatError(f"Target format .{to} isn't supported")
    src_kind, data = detect_kind(src)
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    stem = clean_name(stem)
    dst = out / f"{stem}.{to}"
    if to not in possible_targets(src_kind, src_ext):
        if to == normalise_target(src_ext):
            raise UnsupportedFormatError("The file is already in that format")
        if src_kind == "audio" and kind_of(to) == "video":
            raise UnsupportedFormatError("Can't turn audio into video (there are no pictures to use)")
        raise UnsupportedFormatError(f"Can't convert a {src_kind} file to .{to}")

    if src_kind in ("audio", "video"):
        return _ffmpeg_convert(src, dst, kind_of(to) or "audio", guard, data), src_kind
    if src_kind == "document":
        return _pdf_to_images(src, out, stem, to, guard), src_kind
    return _image_convert(src, dst, to, guard), src_kind


# ── compress ──
# Low: barely smaller, looks the same. Medium: a good balance. High: as small as it gets.
COMPRESS_LEVELS = ("low", "medium", "high")
_VIDEO_SQUEEZE = {
    "low": {"crf": 26, "audio_bitrate": "128k", "max_w": 1920},
    "medium": {"crf": 30, "audio_bitrate": "96k", "max_w": 1280},
    "high": {"crf": 34, "audio_bitrate": "64k", "max_w": 854},
}
_AUDIO_SQUEEZE = {"low": "160k", "medium": "112k", "high": "64k"}
_IMAGE_SQUEEZE = {"low": (85, 3000), "medium": (70, 2000), "high": (50, 1280)}  # (quality, longest side)


def compress(
    src: str | Path, level: str, out_dir: str | Path, *, stem: str = "file", src_ext: str = "", guard: Guard
) -> tuple[Path, str]:
    """Make a file smaller: videos re-encoded (H.264 MP4, smaller picture at higher levels),
    audio as MP3 at a lower bitrate, photos as JPEG (WebP when they're transparent) at a
    lower quality and size, anything else zipped. Returns (result, the source's kind)."""
    src = Path(src)
    if level not in COMPRESS_LEVELS:
        raise UnsupportedFormatError("Pick low, medium or high")
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    stem = clean_name(stem)
    kind, data = "other", None
    if _is_image(src):  # photos don't need ffmpeg to be told apart
        kind = "image"
    elif have_ffmpeg():
        try:
            kind, data = detect_kind(src)
        except MediaError:
            kind, data = "other", None
    if kind == "video":
        q = _VIDEO_SQUEEZE[level]
        w = q["max_w"]
        override = {
            "crf": q["crf"], "preset": "medium", "audio_bitrate": q["audio_bitrate"],
            # never larger than max_w wide, even sizes for H.264, never upscaled
            "vf": f"scale='min({w},iw)':-2",
        }  # fmt: skip
        return _ffmpeg_convert(src, out / f"{stem}.mp4", "video", guard, data, override), kind
    if kind == "audio":
        return _ffmpeg_convert(
            src, out / f"{stem}.mp3", "audio", guard, data, {"audio_bitrate": _AUDIO_SQUEEZE[level]}
        ), kind
    if kind == "image":
        return _image_squeeze(src, out, stem, level, guard), kind
    return _zip_squeeze(src, out, stem, src_ext, guard), kind


def _is_image(src: Path) -> bool:
    try:
        from PIL import Image
    except ImportError:
        return False
    try:
        with Image.open(src) as im:
            im.verify()
        return True
    except Exception:  # not an image Pillow can read
        return False


def _image_squeeze(src: Path, out: Path, stem: str, level: str, guard: Guard) -> Path:
    try:
        from PIL import Image, ImageOps, UnidentifiedImageError
    except ImportError as e:
        raise MissingDependencyError("Pillow isn't installed on this server") from e
    quality, longest = _IMAGE_SQUEEZE[level]
    try:
        with Image.open(src) as im:
            if im.size[0] * im.size[1] > MAX_IMAGE_PIXELS:
                raise LimitError("That image is too large to compress")
            im = ImageOps.exif_transpose(im)  # keep it the right way up once the EXIF is gone
            im.thumbnail((longest, longest))
            alpha = im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info)
            if alpha:
                dst = out / f"{stem}.webp"
                im.convert("RGBA").save(dst, "WEBP", quality=quality, method=6)
            else:
                dst = out / f"{stem}.jpg"
                im.convert("RGB").save(dst, "JPEG", quality=quality, optimize=True, progressive=True)
    except UnidentifiedImageError as e:
        raise ConversionError("That isn't a readable image") from e
    except (OSError, Image.DecompressionBombError, ValueError) as e:
        raise ConversionError("Couldn't compress that image") from e
    guard.progress(99.0)
    return dst


def _zip_squeeze(src: Path, out: Path, stem: str, src_ext: str, guard: Guard) -> Path:
    """Any other file (documents, PDFs…): packed into a .zip at the strongest setting."""
    import zipfile

    ext = (src_ext or "").lstrip(".")[:10]
    dst = out / f"{stem}.zip"
    with zipfile.ZipFile(dst, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.write(src, f"{stem}.{ext}" if ext else stem)
    guard.progress(99.0)
    return dst


def _duration(data: dict) -> float:
    try:
        return float((data.get("format") or {}).get("duration") or 0)
    except (TypeError, ValueError):
        return 0.0


def _ffmpeg_convert(
    src: Path, dst: Path, dst_kind: str, guard: Guard, data: dict | None, override: dict | None = None
) -> Path:
    _need_ffmpeg()
    try:
        import ffmpeg
    except ImportError as e:
        raise MissingDependencyError("ffmpeg-python isn't installed on this server") from e
    data = data if data is not None else probe(src)
    streams = data.get("streams", [])
    has_audio = any(s.get("codec_type") == "audio" for s in streams)
    has_video = any(
        s.get("codec_type") == "video" and s.get("disposition", {}).get("attached_pic") != 1 for s in streams
    )
    if not has_audio and dst_kind == "audio":
        raise ConversionError("That file has no sound to extract")
    if dst_kind == "video" and not has_video:
        raise UnsupportedFormatError("That file has no video stream")
    total = _duration(data)
    limit_s = guard.max_video_s if has_video else guard.max_audio_s
    if total and total > limit_s:
        raise LimitError(f"That is {int(total // 60)} minutes long. The limit is {limit_s // 60} minutes.")

    ext = dst.suffix.lstrip(".")
    if dst_kind == "audio":
        args = {"vn": None, **AUDIO_CODECS[ext]}  # vn: drop the picture
    else:
        args = dict(VIDEO_CODECS[ext])
        if not has_audio:
            args.pop("acodec", None)
    if override:  # compression: stronger settings (and a smaller picture) than a plain convert
        args.update(override)
        if not has_audio:
            args.pop("audio_bitrate", None)
    args["threads"] = 2
    args["fs"] = guard.max_bytes  # ffmpeg stops writing at this size
    cmd = (
        ffmpeg.input(str(src), protocol_whitelist="file")
        .output(str(dst), map_metadata=-1, **args)
        .global_args("-nostdin", "-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats")
        .overwrite_output()
        .compile()
    )
    log = dst.with_name(dst.name + ".log")
    try:
        with log.open("wb") as err:
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=err, text=True)  # noqa: S603
            try:
                _watch_ffmpeg(proc, total, guard)
            finally:
                if proc.poll() is None:
                    proc.kill()
                proc.wait()
        if proc.returncode != 0:
            reason = log.read_text("utf-8", "replace").strip().splitlines()
            raise ConversionError(
                f"ffmpeg couldn't convert that file to .{ext}" + (f": {reason[-1][:200]}" if reason else "")
            )
        if dst.stat().st_size >= guard.max_bytes:
            raise LimitError(f"The result is larger than the {_mb(guard.max_bytes)} limit.")
    except BaseException:
        dst.unlink(missing_ok=True)  # never leave a half-written file behind
        raise
    finally:
        log.unlink(missing_ok=True)
    return dst


def _watch_ffmpeg(proc: subprocess.Popen, total: float, guard: Guard) -> None:
    """Read ffmpeg's -progress lines; stop it when the guard says so."""
    stop = threading.Event()

    def watchdog() -> None:  # a quiet ffmpeg would block the read below, so check on a timer too
        while not stop.wait(1.0):
            try:
                guard.check()
            except MediaError:
                proc.kill()
                return

    t = threading.Thread(target=watchdog, daemon=True)
    t.start()
    try:
        for line in proc.stdout or []:
            if line.startswith(("out_time_us=", "out_time_ms=")):
                try:
                    secs = int(line.split("=", 1)[1]) / 1_000_000
                except ValueError:
                    continue
                if total > 0:
                    guard.progress(max(0.0, min(99.0, secs / total * 100)))
        proc.wait()
    finally:
        stop.set()
        t.join(2)
    guard.check()  # raises if the watchdog killed it


def _pdf_to_images(src: Path, out: Path, stem: str, to: str, guard: Guard) -> Path:
    try:
        from pdf2image import convert_from_path, pdfinfo_from_path
        from pdf2image.exceptions import PDFInfoNotInstalledError, PDFPageCountError, PDFSyntaxError
    except ImportError as e:
        raise MissingDependencyError("pdf2image isn't installed on this server") from e
    fmt = {"jpg": "JPEG", "tiff": "TIFF"}.get(to, to.upper())
    try:
        pages = int(pdfinfo_from_path(str(src), timeout=60)["Pages"])
        if pages > MAX_PDF_PAGES:
            raise LimitError(f"That PDF has {pages} pages. The limit is {MAX_PDF_PAGES}.")
        written: list[Path] = []
        for i in range(1, pages + 1):  # one page at a time keeps memory small
            guard.check()
            (page,) = convert_from_path(str(src), dpi=PDF_DPI, first_page=i, last_page=i, timeout=120)
            dst = out / (f"{stem}-{i:03d}.{to}" if pages > 1 else f"{stem}.{to}")
            (page.convert("RGB") if fmt == "JPEG" else page).save(dst, fmt)
            page.close()
            written.append(dst)
            guard.progress(i / pages * 95)
    except PDFInfoNotInstalledError as e:
        raise MissingDependencyError("poppler isn't installed on this server") from e
    except (PDFPageCountError, PDFSyntaxError, KeyError, ValueError) as e:
        raise ConversionError("That isn't a readable PDF") from e
    except MediaError:
        raise
    except Exception as e:
        raise ConversionError("Couldn't convert that PDF") from e
    if len(written) == 1:
        return written[0]
    zpath = out / f"{stem}.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_STORED) as z:
        for p in written:
            z.write(p, p.name)
    for p in written:
        p.unlink(missing_ok=True)
    return zpath


def _image_convert(src: Path, dst: Path, to: str, guard: Guard) -> Path:
    try:
        from PIL import Image, UnidentifiedImageError
    except ImportError as e:
        raise MissingDependencyError("Pillow isn't installed on this server") from e
    fmt = {"jpg": "JPEG", "tiff": "TIFF", "pdf": "PDF"}.get(to, to.upper())
    try:
        with Image.open(src) as im:
            if im.size[0] * im.size[1] > MAX_IMAGE_PIXELS:
                raise LimitError("That image is too large to convert")
            im.load()
            if fmt in ("JPEG", "PDF", "BMP") and im.mode in ("RGBA", "LA", "P", "PA"):
                # these formats have no transparency: put it on white
                bg = Image.new("RGB", im.size, "white")
                rgba = im.convert("RGBA")
                bg.paste(rgba, mask=rgba.split()[-1])
                im = bg
            elif fmt in ("JPEG", "PDF") and im.mode not in ("RGB", "L"):
                im = im.convert("RGB")
            im.save(dst, fmt, **({"quality": 95} if fmt == "JPEG" else {}))
    except UnidentifiedImageError as e:
        raise ConversionError("That isn't a readable image") from e
    except (OSError, Image.DecompressionBombError, ValueError) as e:
        dst.unlink(missing_ok=True)
        raise ConversionError(f"Couldn't convert that image to .{to}") from e
    guard.progress(99.0)
    return dst
