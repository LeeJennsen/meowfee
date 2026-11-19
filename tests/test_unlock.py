"""Media tool, Unlock: real encrypted PDF / Office / ZIP files, wrong passwords, limits and privacy."""

import io
import json
import shutil
import subprocess
import time
import zipfile

import msoffcrypto
import pikepdf
import pytest
import pyzipper
from msoffcrypto.format.ooxml import OOXMLFile
from openpyxl import Workbook, load_workbook

from meowfee.services import mediatool as mt
from meowfee.services import mediaunlock as mu

from .conftest import H, user

PW = "correct horse"
needs_zip_cli = pytest.mark.skipif(shutil.which("zip") is None, reason="zip not installed")


@pytest.fixture
def settings(client):
    s = client.app.state.settings
    saved = {k: getattr(s, k) for k in ("media_tool", "media_max_mb", "media_jobs_per_hour")}
    yield s
    for k, v in saved.items():
        setattr(s, k, v)


@pytest.fixture
def jobs(client):
    return client.app.state.media_jobs


def pdf_bytes(**enc):
    pdf = pikepdf.new()
    pdf.add_blank_page(page_size=(200, 200))
    buf = io.BytesIO()
    kw = {"encryption": pikepdf.Encryption(**enc)} if enc else {}
    pdf.save(buf, **kw)
    return buf.getvalue()


def encrypt_office(data, password):
    out = io.BytesIO()
    OOXMLFile(io.BytesIO(data)).encrypt(password, out)
    return out.getvalue()


def xlsx_bytes(password=None):
    wb = Workbook()
    wb.active["A1"] = "secret"
    buf = io.BytesIO()
    wb.save(buf)
    return encrypt_office(buf.getvalue(), password) if password else buf.getvalue()


def docx_bytes(password=None):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
        )
        z.writestr(
            "word/document.xml", "<w:document>" + "text " * 4000 + "</w:document>"
        )  # (tiny packages trip a msoffcrypto encrypt bug)
    return encrypt_office(buf.getvalue(), password) if password else buf.getvalue()


def aes_zip(files, password=PW):
    buf = io.BytesIO()
    with pyzipper.AESZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED, encryption=pyzipper.WZ_AES) as z:
        z.setpassword(password.encode())
        for n, d in files.items():
            z.writestr(n, d)
    return buf.getvalue()


def unlock(c, data, password, name="f.pdf"):
    return c.post("/api/media/unlock", files={"file": (name, data)}, data={"password": password}, headers=H)


def wait(c, job_id, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        j = next(x for x in c.get("/api/media/jobs", headers=H).json()["jobs"] if x["id"] == job_id)
        if j["status"] in ("done", "failed"):
            return j
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def run(c, data, password, name):
    r = unlock(c, data, password, name)
    assert r.status_code == 200, r.text
    return wait(c, r.json()["job"]["id"])


def download(c, j):
    r = c.get(f"/api/media/jobs/{j['id']}/file", headers=H)
    assert r.status_code == 200
    return r.content


def no_jobs(c):
    return c.get("/api/media/jobs", headers=H).json()["jobs"] == []


# ── PDF ─────────────────────────────────────────────────────────────────────
def test_pdf_with_password_is_unlocked():
    c = user("sam")
    j = run(c, pdf_bytes(user=PW, owner="owner-pw"), PW, "Tax return.pdf")
    assert j["status"] == "done" and j["name"] == "Tax return (unlocked).pdf"
    assert j["note"] == "Password removed"
    with pikepdf.open(io.BytesIO(download(c, j))) as pdf:  # opens with no password
        assert not pdf.is_encrypted and len(pdf.pages) == 1


def test_pdf_owner_password_is_accepted_too():
    c = user("sam")
    assert run(c, pdf_bytes(user=PW, owner="owner-pw"), "owner-pw", "a.pdf")["status"] == "done"


def test_pdf_owner_only_restrictions_removed_with_empty_password():
    c = user("sam")
    data = pdf_bytes(user="", owner="owner-pw", allow=pikepdf.Permissions(print_lowres=False, extract=False))
    with pikepdf.open(io.BytesIO(data)) as p:
        assert p.is_encrypted and not p.allow.extract
    j = run(c, data, "", "locked.pdf")
    assert j["status"] == "done" and j["note"] == "Restrictions removed"
    with pikepdf.open(io.BytesIO(download(c, j))) as p:
        assert not p.is_encrypted and p.allow.extract and p.allow.print_highres


def test_pdf_wrong_password_is_a_field_error_and_keeps_nothing(jobs):
    c = user("sam")
    before = set(jobs.root.iterdir())
    r = unlock(c, pdf_bytes(user=PW, owner="x"), "nope", "a.pdf")
    assert r.status_code == 400
    assert r.json()["field"] == "password" and r.json()["detail"] == "That password isn't right"
    assert no_jobs(c) and set(jobs.root.iterdir()) == before  # not even the uploaded file stays on disk
    r = unlock(c, pdf_bytes(user=PW, owner="x"), "", "a.pdf")  # empty on a locked file
    assert r.status_code == 400 and r.json()["field"] == "password"
    assert no_jobs(c)


def test_unprotected_pdf_says_so():
    c = user("sam")
    r = unlock(c, pdf_bytes(), "", "plain.pdf")
    assert r.status_code == 400 and r.json()["field"] == "file"
    assert "isn't password protected" in r.json()["detail"]
    assert no_jobs(c)


# ── Office ──────────────────────────────────────────────────────────────────
def test_xlsx_unlocked_and_named_by_content():
    c = user("sam")
    j = run(c, xlsx_bytes(PW), PW, "budget.bin")  # the extension is not what decides
    assert j["status"] == "done" and j["name"] == "budget (unlocked).xlsx"
    out = download(c, j)
    assert not msoffcrypto.OfficeFile(io.BytesIO(out)).is_encrypted() if out[:2] != b"PK" else True
    assert load_workbook(io.BytesIO(out)).active["A1"].value == "secret"


def test_docx_unlocked():
    c = user("sam")
    j = run(c, docx_bytes(PW), PW, "letter.docx")
    assert j["status"] == "done" and j["name"] == "letter (unlocked).docx"
    with zipfile.ZipFile(io.BytesIO(download(c, j))) as z:
        assert "word/document.xml" in z.namelist()


def test_office_wrong_password():
    c = user("sam")
    r = unlock(c, docx_bytes(PW), "bad", "letter.docx")
    assert r.status_code == 400 and r.json()["field"] == "password"
    assert no_jobs(c)


def test_office_not_encrypted():
    c = user("sam")
    r = unlock(c, xlsx_bytes(), PW, "plain.xlsx")  # a plain xlsx is a zip with no password
    assert r.status_code == 400 and "isn't password protected" in r.json()["detail"]


# ── ZIP ─────────────────────────────────────────────────────────────────────
def test_aes_zip_unlocked():
    c = user("sam")
    j = run(c, aes_zip({"a.txt": b"hello", "d/b.txt": b"world"}), PW, "pack.zip")
    assert j["status"] == "done" and j["name"] == "pack (unlocked).zip"
    with zipfile.ZipFile(io.BytesIO(download(c, j))) as z:  # the standard library opens it: no password
        assert z.read("a.txt") == b"hello" and z.read("d/b.txt") == b"world"
        assert not any(i.flag_bits & 1 for i in z.infolist())


@needs_zip_cli
def test_zipcrypto_zip_unlocked(tmp_path):
    (tmp_path / "a.txt").write_text("legacy")
    subprocess.run(["zip", "-q", "-P", PW, "old.zip", "a.txt"], cwd=tmp_path, check=True)
    data = (tmp_path / "old.zip").read_bytes()
    c = user("sam")
    j = run(c, data, PW, "old.zip")
    assert j["status"] == "done"
    with zipfile.ZipFile(io.BytesIO(download(c, j))) as z:
        assert z.read("a.txt") == b"legacy"
    r = unlock(c, data, "wrong", "old.zip")
    assert r.status_code == 400 and r.json()["field"] == "password"


def test_zip_wrong_password():
    c = user("sam")
    r = unlock(c, aes_zip({"a.txt": b"x"}), "nope", "p.zip")
    assert r.status_code == 400 and r.json()["field"] == "password"
    assert no_jobs(c)


def test_plain_zip_not_encrypted():
    c = user("sam")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("a.txt", "x")
    r = unlock(c, buf.getvalue(), PW, "p.zip")
    assert r.status_code == 400 and "isn't password protected" in r.json()["detail"]


@pytest.mark.parametrize("name", ["../evil.txt", "/etc/passwd", "a/../../b", "..\\win.txt", "C:/x.txt"])
def test_zip_slip_names_rejected(name):
    c = user("sam")
    r = unlock(c, aes_zip({name: b"x"}), PW, "p.zip")
    assert r.status_code == 415 and "aren't safe" in r.json()["detail"]
    assert no_jobs(c)


def test_zip_too_many_files():
    c = user("sam")
    r = unlock(c, aes_zip({f"f{i}.txt": b"x" for i in range(2001)}), PW, "p.zip")
    assert r.status_code == 413 and "2000 files" in r.json()["detail"]
    assert no_jobs(c)


def test_zip_bomb_total_size(settings):
    c = user("sam")
    settings.media_max_mb = 1
    data = aes_zip({"zeros.bin": b"\0" * (3 * 1024 * 1024)})  # small to upload, 3 MB unpacked
    assert len(data) < 1024 * 1024
    r = unlock(c, data, PW, "bomb.zip")
    assert r.status_code == 413 and "unpacks to more than" in r.json()["detail"]
    assert no_jobs(c)


def test_zip_that_lies_about_its_size_is_stopped_while_unpacking(settings, tmp_path):
    src = tmp_path / "in.zip"
    src.write_bytes(aes_zip({"zeros.bin": b"\0" * (3 * 1024 * 1024)}))
    info = mu.LockInfo("zip", True, "zip")
    guard = mt.Guard(deadline=time.monotonic() + 60, max_bytes=1024 * 1024)
    real = mu._zip_infos
    mu._zip_infos = lambda z, m: z.infolist()  # skip the up-front size check, as a forged header would
    try:
        with pytest.raises(mt.LimitError):
            mu.unlock(src, tmp_path / "out", info, PW, "x", guard)
    finally:
        mu._zip_infos = real
    assert not list((tmp_path / "out").glob("unlocked*"))


# ── other files and the rules around them ───────────────────────────────────
def test_unsupported_type():
    c = user("sam")
    r = unlock(c, b"just some text, nothing locked", PW, "notes.txt")
    assert r.status_code == 415 and r.json()["field"] == "file"
    assert r.json()["detail"] == "Unlocking works for PDF, Word/Excel/PowerPoint and ZIP files"
    assert no_jobs(c)


def test_empty_upload():
    assert unlock(user("sam"), b"", PW, "a.pdf").status_code == 400


def test_attempt_limit_per_file_then_even_the_right_password_waits():
    c = user("sam")
    data = pdf_bytes(user=PW, owner="x")
    for _ in range(5):
        assert unlock(c, data, "wrong", "a.pdf").status_code == 400
    r = unlock(c, data, "wrong", "a.pdf")
    assert r.status_code == 429 and r.json()["field"] == "password"
    assert "Too many wrong passwords" in r.json()["detail"]
    assert unlock(c, data, PW, "a.pdf").status_code == 429  # no free guess once the limit is reached
    assert unlock(c, pdf_bytes(user=PW, owner="y"), PW, "b.pdf").status_code == 200  # another file is fine


def test_attempt_limit_per_person():
    c = user("sam")
    for i in range(20):  # a new file each time, so only the per-person limit can stop this
        assert unlock(c, pdf_bytes(user=f"p{i}", owner="x"), "wrong", "a.pdf").status_code == 400
    assert unlock(c, pdf_bytes(user="zz", owner="x"), "wrong", "a.pdf").status_code == 429
    assert unlock(user("kim"), pdf_bytes(user=PW, owner="x"), PW, "a.pdf").status_code == 200


def test_results_are_owner_only():
    a, b = user("sam"), user("kim")
    j = run(a, pdf_bytes(user=PW, owner="x"), PW, "a.pdf")
    assert b.get(f"/api/media/jobs/{j['id']}/file", headers=H).status_code == 404
    assert b.delete(f"/api/media/jobs/{j['id']}", headers=H).status_code == 404
    assert a.get(f"/api/media/jobs/{j['id']}/file", headers=H).status_code == 200


def test_needs_sign_in(new_client):
    r = new_client().post("/api/media/unlock", files={"file": ("a.pdf", b"x")}, data={"password": "x"})
    assert r.status_code in (401, 403)


def test_switch_off(settings):
    c = user("sam")
    settings.media_tool = False
    assert unlock(c, pdf_bytes(user=PW), PW).status_code == 404


def test_password_never_in_job_json_errors_or_logs(jobs, caplog):
    secret = "Zebra-Quartz-9931"
    c = user("sam")
    with caplog.at_level("DEBUG"):
        j = run(c, pdf_bytes(user=secret, owner="x"), secret, "a.pdf")
        r = unlock(c, pdf_bytes(user=secret, owner="x"), secret + "x", "b.pdf")
        listing = c.get("/api/media/jobs", headers=H).text
    assert secret not in json.dumps(j) and secret not in listing
    assert secret not in r.text
    assert secret not in caplog.text
    for job in jobs.jobs.values():
        assert secret not in repr(vars(job))


def test_original_is_deleted_after_the_job(jobs):
    j = run(user("sam"), pdf_bytes(user=PW, owner="x"), PW, "a.pdf")
    assert not list(jobs.jobs[j["id"]].dir.glob("input*"))
