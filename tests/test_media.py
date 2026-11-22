"""Media tool: link downloads (yt-dlp, mocked), file conversion, and the safety rules around them."""

import io
import shutil
import subprocess
import time
import zipfile
from typing import ClassVar

import pytest
from PIL import Image

from meowfee.services import mediatool as mt

from .conftest import H, user

HAS_FFMPEG = shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None
HAS_POPPLER = shutil.which("pdftoppm") is not None
needs_ffmpeg = pytest.mark.skipif(not HAS_FFMPEG, reason="ffmpeg not installed")
needs_poppler = pytest.mark.skipif(not HAS_POPPLER, reason="poppler not installed")


@pytest.fixture
def settings(client):
    s = client.app.state.settings
    keys = ("media_tool", "media_max_mb", "media_jobs_per_hour", "media_max_audio_min")
    saved = {k: getattr(s, k) for k in keys}
    yield s
    for k, v in saved.items():
        setattr(s, k, v)


@pytest.fixture
def jobs(client):
    return client.app.state.media_jobs


def png_bytes(size=(40, 30), mode="RGBA"):
    buf = io.BytesIO()
    Image.new(mode, size, (200, 30, 30, 128)).save(buf, "PNG")
    return buf.getvalue()


def convert(c, data, to, name="pic.png"):
    return c.post("/api/media/convert", files={"file": (name, data)}, data={"format": to}, headers=H)


def wait(c, job_id, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        js = c.get("/api/media/jobs", headers=H).json()["jobs"]
        j = next(x for x in js if x["id"] == job_id)
        if j["status"] in ("done", "failed"):
            return j
        time.sleep(0.1)
    raise AssertionError("job did not finish")


def run(c, data, to, name="pic.png"):
    r = convert(c, data, to, name)
    assert r.status_code == 200, r.text
    return wait(c, r.json()["job"]["id"])


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


# ── what's enabled ──────────────────────────────────────────────────────────
def test_info(settings, new_client):
    c = user("sam")
    r = c.get("/api/media/info", headers=H).json()
    assert r["enabled"] and r["limits"]["max_mb"] == 300 and r["limits"]["max_video_min"] == 60
    assert r["limits"]["max_audio_min"] == 180 and r["limits"]["jobs_per_hour"] == 10
    assert r["limits"]["timeout_min"] == 15 and r["limits"]["keep_minutes"] == 60
    assert "png" in r["targets"]["image"] and "pdf" in r["targets"]["image"]
    assert new_client().get("/api/media/info").status_code in (401, 403)  # sign-in needed


def test_switch_off(settings):
    c = user("sam")
    settings.media_tool = False
    assert c.get("/api/media/info", headers=H).json()["enabled"] is False
    assert c.get("/api/media/jobs", headers=H).status_code == 404
    assert convert(c, png_bytes(), "jpg").status_code == 404
    assert c.post("/api/media/download", json={"url": "https://vimeo.com/1"}, headers=H).status_code == 404


def test_missing_tools_are_reported(monkeypatch):
    monkeypatch.setattr(mt, "have_ffmpeg", lambda: False)
    c = user("sam")
    r = c.get("/api/media/info", headers=H).json()
    assert r["download"] is False and r["download_formats"] == {"audio": [], "video": []}
    assert r["targets"]["audio"] == [] and r["available"]["ffmpeg"] is False
    r = c.post("/api/media/download", json={"url": "https://vimeo.com/1"}, headers=H)
    assert r.status_code == 400


# ── SSRF ────────────────────────────────────────────────────────────────────
BAD_URLS = [
    "http://localhost/video.mp4",
    "http://localhost:8000/api/me",
    "http://127.0.0.1/",
    "http://127.1/",
    "http://0.0.0.0/",
    "http://169.254.169.254/metadata/instance",
    "http://10.0.0.5/a.mp3",
    "http://192.168.1.1/",
    "http://172.16.0.9/",
    "http://100.64.0.1/",
    "http://[::1]/",
    "http://[fe80::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://user:pw@vimeo.com/1",
    "ftp://vimeo.com/1.mp4",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "vimeo.com/1",
    "https://example.com/video.mp4",  # an unknown site: yt-dlp's generic extractor is never used
    "https://evil.test/https://www.youtube.com/watch?v=abcdefghijk",
    "",
]


@pytest.mark.parametrize("url", BAD_URLS)
def test_download_rejects_bad_links(url):
    c = user("sam")
    r = c.post("/api/media/download", json={"url": url, "mode": "audio"}, headers=H)
    assert r.status_code in (400, 422), (url, r.text)
    assert r.json().get("field") in ("url", None)
    assert c.get("/api/media/jobs", headers=H).json()["jobs"] == []  # nothing was queued


def test_dns_pointing_inside_is_rejected():
    ok = ["93.184.216.34"]
    assert mt.check_url("https://vimeo.com/123", resolve=lambda h: ok)
    for ips in (
        ["127.0.0.1"],
        ["10.1.2.3"],
        ["169.254.169.254"],
        ["93.184.216.34", "192.168.0.2"],
        ["::1"],
        [],
    ):
        with pytest.raises(mt.InvalidURLError):
            mt.check_url("https://vimeo.com/123", resolve=lambda h, ips=ips: ips)


def test_allow_list_never_has_generic():
    names = " ".join(mt.ALLOWED_EXTRACTORS + mt._ALLOWED_RE).lower()
    assert "generic" not in names and "default" not in names and "all" not in mt._ALLOWED_RE


class FakeYDL:
    """Stands in for yt_dlp.YoutubeDL: records the options, writes a small file."""

    opts: ClassVar[dict] = {}
    fail: str | None = None
    duration = 120

    def __init__(self, opts):
        type(self).opts = opts

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def extract_info(self, url, download=False):
        import yt_dlp

        if self.fail:
            raise yt_dlp.utils.DownloadError(self.fail)
        return {"id": "x1", "title": "My / Song: <live>", "duration": self.duration}

    def process_ie_result(self, info, download=True):
        out = self.opts["outtmpl"].replace("%(ext)s", "mp3")
        with open(out, "wb") as f:
            f.write(b"ID3" + b"\0" * 2000)
        self.opts["progress_hooks"][0](
            {"status": "downloading", "downloaded_bytes": 500, "total_bytes": 1000, "filename": out}
        )
        return info


@pytest.fixture
def fake_ytdlp(monkeypatch):
    import yt_dlp

    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYDL)
    monkeypatch.setattr(mt, "_resolve", lambda host: ["93.184.216.34"])
    monkeypatch.setattr(mt, "have_ffmpeg", lambda: True)
    FakeYDL.fail, FakeYDL.duration, FakeYDL.opts = None, 120, {}
    return FakeYDL


def dl(c, url="https://soundcloud.com/a/b", mode="audio", **kw):
    return c.post("/api/media/download", json={"url": url, "mode": mode, **kw}, headers=H)


def test_download_job_and_safe_options(fake_ytdlp):
    c = user("sam")
    r = dl(c, format="mp3")
    assert r.status_code == 200, r.text
    j = wait(c, r.json()["job"]["id"])
    assert j["status"] == "done" and j["name"] == "My Song live.mp3"  # a safe name, not the raw title
    o = fake_ytdlp.opts
    assert "generic" not in str(o["allowed_extractors"]).lower() and "default" not in o["allowed_extractors"]
    assert o["ignoreconfig"] is True and o["noplaylist"] is True and o["noprogress"] is True
    assert not o.get("cookiesfrombrowser") and not o.get("cookiefile") and "exec" not in str(o).lower()
    assert o["max_filesize"] == 300 * 1024 * 1024
    f = c.get(f"/api/media/jobs/{j['id']}/file", headers=H)
    assert f.status_code == 200 and f.headers["content-disposition"].startswith("attachment")
    assert f.content.startswith(b"ID3")


def test_youtube_bot_check_is_friendly(fake_ytdlp):
    fake_ytdlp.fail = "ERROR: [youtube] abc: Sign in to confirm you’re not a bot. Use --cookies-from-browser"
    c = user("sam")
    j = wait(c, dl(c, "https://www.youtube.com/watch?v=abcdefghijk").json()["job"]["id"])
    assert j["status"] == "failed" and "blocked this server" in j["error"] and "another site" in j["error"]
    assert "cookies" not in j["error"].lower()
    assert "doesn't exist" in mt.friendly_download_error("HTTP Error 404: Not Found")


def test_download_too_long(fake_ytdlp):
    fake_ytdlp.duration = 61 * 60  # video limit is 60 min, audio 180
    c = user("sam")
    j = wait(c, dl(c, "https://vimeo.com/1", "video").json()["job"]["id"])
    assert j["status"] == "failed" and "60 minutes" in j["error"]
    c.delete(f"/api/media/jobs/{j['id']}", headers=H)
    assert wait(c, dl(c, "https://vimeo.com/1", "audio").json()["job"]["id"])["status"] == "done"


# ── uploads and conversion ──────────────────────────────────────────────────
def test_image_conversion_and_download():
    c = user("sam")
    j = run(c, png_bytes(), "jpg", "../../my pic?.png")
    assert j["status"] == "done" and j["name"] == "my pic.jpg" and j["size"] > 0 and j["expires_at"]
    f = c.get(f"/api/media/jobs/{j['id']}/file", headers=H)
    assert f.status_code == 200 and f.headers["content-disposition"].startswith("attachment")
    assert Image.open(io.BytesIO(f.content)).format == "JPEG"
    j2 = run(c, png_bytes(), "pdf")
    assert j2["status"] == "done" and j2["name"].endswith(".pdf")
    assert c.get(f"/api/media/jobs/{j2['id']}/file", headers=H).content.startswith(b"%PDF")


def test_type_is_checked_by_content_not_name(jobs):
    c = user("sam")
    before = len(jobs.jobs)
    for name, data in [
        ("song.mp3", b"just some text, not audio" * 50),
        ("a.png", b"not a png"),
        ("x.pdf", b"hello"),
    ]:
        r = convert(c, data, "wav", name)
        assert r.status_code in (400, 415), (name, r.text)
        assert r.json()["field"] in ("file", "format")
    hls = b"#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:1,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n"
    assert convert(c, hls, "mp3", "list.m3u8").status_code in (400, 415)
    assert len(jobs.jobs) == before  # refused uploads leave nothing behind
    # an image that is really a PNG converts even when it is named .txt
    assert run(c, png_bytes(), "jpg", "photo.txt")["status"] == "done"


def test_bad_targets():
    c = user("sam")
    assert convert(c, png_bytes(), "exe").json()["field"] == "format"
    assert convert(c, png_bytes(), "mp3").status_code == 400  # image -> audio
    assert convert(c, png_bytes(), "png").status_code == 400  # same format
    assert c.post("/api/media/convert", json={"x": 1}, headers=H).status_code == 400  # not a form upload


def test_upload_size_limit(settings, jobs):
    c = user("sam")
    settings.media_max_mb = 1
    big = b"\x89PNG" + b"0" * (2 * 1024 * 1024)
    r = convert(c, big, "jpg")
    assert r.status_code == 413 and r.json()["field"] == "file"
    assert c.get("/api/media/jobs", headers=H).json()["jobs"] == []
    assert {p for p in jobs.root.iterdir()} == {j.dir for j in jobs.jobs.values()}  # no orphan folder


def test_owner_only(pair):
    a, b = pair
    j = run(a, png_bytes(), "jpg")
    for c in (b, user("eve")):
        assert c.get(f"/api/media/jobs/{j['id']}/file", headers=H).status_code == 404
        assert c.delete(f"/api/media/jobs/{j['id']}", headers=H).status_code == 404
        assert c.get("/api/media/jobs", headers=H).json()["jobs"] == []
    assert a.get(f"/api/media/jobs/{j['id']}/file", headers=H).status_code == 200
    assert a.get("/api/media/jobs/nope/file", headers=H).status_code == 404
    assert len(j["id"]) >= 20


def test_files_are_not_in_the_library(jobs):
    c = user("sam")
    j = run(c, png_bytes(), "jpg")
    path = jobs.jobs[j["id"]].path
    assert path.is_relative_to(jobs.root)
    assert c.get(f"/media/{path.name}").status_code in (401, 404)


def test_delete_and_expiry(jobs):
    c = user("sam")
    j = run(c, png_bytes(), "jpg")
    folder = jobs.jobs[j["id"]].dir
    assert folder.exists() and not list(folder.glob("input*"))  # the upload is dropped once converted
    assert c.delete(f"/api/media/jobs/{j['id']}", headers=H).status_code == 200
    assert not folder.exists() and c.get("/api/media/jobs", headers=H).json()["jobs"] == []
    # expiry: an hour after finishing
    j = run(c, png_bytes(), "jpg")
    job = jobs.jobs[j["id"]]
    assert 3500 < job.expires - time.time() <= 3600
    job.expires = time.time() - 1
    assert c.get("/api/media/jobs", headers=H).json()["jobs"] == []
    assert not job.dir.exists()
    j = run(c, png_bytes(), "jpg")
    jobs.jobs[j["id"]].expires = time.time() - 1
    assert jobs.purge() == 1


def test_one_waiting_job_per_person(jobs):
    c = user("sam")
    j = run(c, png_bytes(), "jpg")
    jobs.jobs[j["id"]].status = "queued"  # as if it were still waiting in line
    r = convert(c, png_bytes(), "webp")
    assert r.status_code == 409 and "waiting" in r.json()["detail"]
    jobs.jobs[j["id"]].status = "done"


def test_stored_files_cap():
    c = user("sam")
    for _ in range(5):
        assert run(c, png_bytes(), "jpg")["status"] == "done"
    r = convert(c, png_bytes(), "jpg")
    assert r.status_code == 409 and "too many" in r.json()["detail"]


def test_rate_limit(settings):
    c = user("sam")
    settings.media_jobs_per_hour = 2
    for _ in range(2):
        j = run(c, png_bytes(), "jpg")
        c.delete(f"/api/media/jobs/{j['id']}", headers=H)
    assert convert(c, png_bytes(), "jpg").status_code == 429
    # the limit is per person
    assert run(user("other"), png_bytes(), "jpg")["status"] == "done"


# ── real conversions ────────────────────────────────────────────────────────
@needs_poppler
def test_pdf_to_images():
    pages = [Image.new("RGB", (300, 400), c) for c in ("white", "red", "blue")]
    buf = io.BytesIO()
    pages[0].save(buf, "PDF", save_all=True, append_images=pages[1:])
    c = user("sam")
    j = run(c, buf.getvalue(), "png", "doc.pdf")
    assert j["status"] == "done" and j["name"] == "doc.zip"
    z = zipfile.ZipFile(io.BytesIO(c.get(f"/api/media/jobs/{j['id']}/file", headers=H).content))
    assert z.namelist() == ["doc-001.png", "doc-002.png", "doc-003.png"]
    one = io.BytesIO()
    pages[0].save(one, "PDF")
    assert run(c, one.getvalue(), "jpg", "one.pdf")["name"] == "one.jpg"


@needs_ffmpeg
def test_wav_to_mp3(tmp_path):
    wav = tmp_path / "tone.wav"
    ffmpeg("-f", "lavfi", "-i", "sine=frequency=440:duration=2", str(wav))
    c = user("sam")
    j = run(c, wav.read_bytes(), "mp3", "tone.wav")
    assert j["status"] == "done", j
    assert j["progress"] == 100
    body = c.get(f"/api/media/jobs/{j['id']}/file", headers=H).content
    assert body[:3] == b"ID3" or body[:2] in (b"\xff\xfb", b"\xff\xf3")
    out = tmp_path / "o.mp3"
    out.write_bytes(body)
    probe = mt.probe(out)
    assert 1.8 < float(probe["format"]["duration"]) < 2.5


@needs_ffmpeg
def test_video_to_mp3_and_audio_to_video_refused(tmp_path):
    mp4 = tmp_path / "clip.mp4"
    ffmpeg(
        "-f", "lavfi", "-i", "testsrc=size=160x120:rate=10:duration=2",
        "-f", "lavfi", "-i", "sine=frequency=300:duration=2",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(mp4),
    )  # fmt: skip
    c = user("sam")
    j = run(c, mp4.read_bytes(), "mp3", "clip.mp4")
    assert j["status"] == "done" and j["name"] == "clip.mp3"
    wav = tmp_path / "a.wav"
    ffmpeg("-f", "lavfi", "-i", "sine=duration=1", str(wav))
    assert convert(c, wav.read_bytes(), "mp4", "a.wav").status_code == 400
    assert run(c, mp4.read_bytes(), "webm", "clip.mp4")["status"] == "done"


@needs_ffmpeg
def test_duration_limit(tmp_path, settings):
    wav = tmp_path / "long.wav"
    ffmpeg("-f", "lavfi", "-i", "anullsrc=r=8000:cl=mono", "-t", "200", str(wav))
    c = user("sam")
    settings.media_max_audio_min = 3  # the file is 3 min 20 s
    j = run(c, wav.read_bytes(), "mp3", "long.wav")
    assert j["status"] == "failed" and "minutes" in j["error"]


def test_names_and_targets():
    assert mt.clean_name("../../etc/pa<ss>wd\x00.png") == "passwd.png"
    assert mt.clean_name("") == "file" and len(mt.clean_name("a" * 500)) == 100
    assert mt.possible_targets("audio") == mt.TARGETS["audio"]
    assert "mp3" in mt.possible_targets("video") and "mp4" not in mt.possible_targets("audio")


def compress(c, data, level, name="pic.png"):
    return c.post("/api/media/compress", files={"file": (name, data)}, data={"level": level}, headers=H)


def test_compress_photos_and_other_files(settings, jobs):
    c = user("squeeze")
    big = png_bytes((2600, 1800), "RGB")
    r = compress(c, big, "high", "holiday.png")
    assert r.status_code == 200, r.text
    j = wait(c, r.json()["job"]["id"])
    assert j["status"] == "done", j["error"]
    assert j["name"] == "holiday.jpg" and j["size"] < len(big)
    assert "MB →" in j["note"] and "% smaller" in j["note"]
    clear = compress(c, png_bytes((300, 200), "RGBA"), "medium")  # transparent: WebP keeps it
    assert wait(c, clear.json()["job"]["id"])["name"].endswith(".webp")
    doc = compress(c, b"hello world, " * 4000, "low", "notes.txt")  # anything else is zipped
    jd = wait(c, doc.json()["job"]["id"])
    assert jd["status"] == "done", jd["error"]
    assert jd["name"] == "notes.zip" and jd["size"] < 52000
    assert compress(c, big, "extreme").status_code == 400


def test_too_big_uploads_say_both_sizes(client):
    c = user("bigfile")
    c.post("/api/couple", headers=H)  # Photos live in a couple space
    s = client.app.state.settings
    old, old_photo = s.max_video_mb, s.max_upload_mb
    s.max_video_mb = s.max_upload_mb = 1
    try:
        mp4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * (2 * 1024 * 1024)
        r = c.post("/api/photos", content=mp4, headers={**H, "content-type": "video/mp4"})
        assert r.status_code == 413 and r.json()["detail"] == "Video (2.0 MB) exceeds 1 MB limit"
    finally:
        s.max_video_mb, s.max_upload_mb = old, old_photo
    assert c.get("/api/me").json()["features"]["limits"]["video_mb"] == old


def test_real_sized_uploads_are_not_caught_by_the_json_limit(client, settings):
    """A video over 1 MB used to be refused as "Request is too large" before its own limit."""
    c = user("bigclip")
    c.post("/api/couple", headers=H)
    mp4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * (3 * 1024 * 1024)
    assert c.post("/api/photos", content=mp4, headers={**H, "content-type": "video/mp4"}).status_code == 200
    s = client.app.state.settings
    was = s.community
    s.community = True
    try:
        c.post("/api/social/join", json={"accept": True}, headers=H)
        r = c.post("/api/social/upload?kind=post", content=mp4, headers={**H, "content-type": "video/mp4"})
        assert r.status_code == 200, r.text
    finally:
        s.community = was
    big = b"hello world, " * 300_000  # ~3.9 MB, through the converter's Compress
    assert compress(c, big, "low", "notes.txt").status_code == 200
    # big JSON is still refused early
    assert (
        c.post(
            "/api/social/posts",
            content=b'{"text": "' + b"x" * 2_000_000 + b'"}',
            headers={**H, "content-type": "application/json"},
        ).status_code
        == 413
    )
