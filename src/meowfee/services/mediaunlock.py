"""Media tool: remove the password from a file the person already has the password for.

This is not a cracker. It tries exactly one password, the one the person typed, and never guesses.
Formats are recognised by looking inside the file, never by its extension:

- PDF (pikepdf): opened with the password, saved again without encryption or restrictions. A PDF that
  only has an owner ("permissions") password opens without any password, so it is unlocked as is.
- Word/Excel/PowerPoint (msoffcrypto-tool): decrypted into the same format, old (.doc/.xls/.ppt) and
  new (.docx/.xlsx/.pptx) alike.
- ZIP (pyzipper; ZipCrypto and AES): extracted with the password and packed again as a plain ZIP, with
  limits on file count and total size (zip bombs) and no absolute or `..` names (zip slip).

The password is only ever an argument: it is not stored, logged or put in an error message.
"""

from __future__ import annotations

import posixpath
import zipfile
from dataclasses import dataclass
from pathlib import Path

from . import mediatool as mt

MAX_ZIP_FILES = 2000
OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
UNSUPPORTED = "Unlocking works for PDF, Word/Excel/PowerPoint and ZIP files"
NOT_LOCKED = "That file isn't password protected, so there is nothing to unlock"
WRONG = "That password isn't right"


class WrongPasswordError(mt.MediaError):
    field = "password"


class NotLockedError(mt.MediaError):
    field = "file"


@dataclass
class LockInfo:
    kind: str  # "pdf" | "office" | "zip"
    needs_password: bool  # False: only restrictions (an owner password) to remove
    ext: str  # extension of the unlocked copy, without the dot


def _unsupported() -> mt.UnsupportedFormatError:
    e = mt.UnsupportedFormatError(UNSUPPORTED)
    e.field = "file"
    return e


# ── looking at the file (no password needed) ──────────────────────────────────


def inspect(path: Path, name_ext: str = "", max_bytes: int = 1 << 62) -> LockInfo:
    """What the file is and whether it is protected. Raises Unsupported / NotLocked / Limit errors."""
    with path.open("rb") as f:
        head = f.read(1024)
    if b"%PDF-" in head:
        return _inspect_pdf(path)
    if head.startswith(OLE_MAGIC):
        return _inspect_office(path, name_ext.lower())
    if head.startswith(b"PK"):
        return _inspect_zip(path, max_bytes)
    raise _unsupported()


def _inspect_pdf(path: Path) -> LockInfo:
    import pikepdf

    try:
        with pikepdf.open(path, password="") as pdf:
            if not pdf.is_encrypted:
                raise NotLockedError(NOT_LOCKED)
    except pikepdf.PasswordError:
        return LockInfo("pdf", True, "pdf")
    except pikepdf.PdfError as e:
        raise mt.ConversionError("That PDF couldn't be read") from e
    return LockInfo("pdf", False, "pdf")


def _ole_ext(path: Path, name_ext: str) -> str:
    import olefile

    try:
        with olefile.OleFileIO(str(path)) as ole:
            streams = {s[0].lower() for s in ole.listdir()}
    except Exception as e:
        raise _unsupported() from e
    if "worddocument" in streams:
        return "doc"
    if "workbook" in streams or "book" in streams:
        return "xls"
    if "powerpoint document" in streams:
        return "ppt"
    if "encryptedpackage" in streams:  # new format: docx / xlsx / pptx is only known after decrypting
        return name_ext if name_ext in {"docx", "xlsx", "pptx"} else "docx"
    raise _unsupported()


def _inspect_office(path: Path, name_ext: str) -> LockInfo:
    import msoffcrypto

    try:
        with path.open("rb") as f:
            encrypted = msoffcrypto.OfficeFile(f).is_encrypted()
    except Exception as e:
        raise _unsupported() from e
    ext = _ole_ext(path, name_ext)
    if not encrypted:
        raise NotLockedError(NOT_LOCKED)
    return LockInfo("office", True, ext)


def _check_member(name: str) -> None:
    n = name.replace("\\", "/")
    if (
        n.startswith("/")
        or (len(n) > 1 and n[1] == ":")
        or "\x00" in n
        or ".." in n.split("/")
        or ".." in posixpath.normpath(n).split("/")
    ):
        raise mt.UnsupportedFormatError("This ZIP has file names that aren't safe, so it was not opened")


def _zip_infos(z: zipfile.ZipFile, max_bytes: int) -> list[zipfile.ZipInfo]:
    infos = z.infolist()
    if len(infos) > MAX_ZIP_FILES:
        raise mt.LimitError(f"This ZIP has more than {MAX_ZIP_FILES} files")
    total = 0
    for i in infos:
        _check_member(i.filename)
        total += i.file_size
        if total > max_bytes:
            raise mt.LimitError(f"This ZIP unpacks to more than {mt._mb(max_bytes)}")
    return infos


def _inspect_zip(path: Path, max_bytes: int) -> LockInfo:
    import pyzipper

    try:
        with pyzipper.AESZipFile(path) as z:
            infos = _zip_infos(z, max_bytes)
    except (zipfile.BadZipFile, NotImplementedError, EOFError) as e:
        raise _unsupported() from e
    if not any(i.flag_bits & 0x1 for i in infos):
        raise NotLockedError(NOT_LOCKED)
    return LockInfo("zip", True, "zip")


# ── checking the password (fast, before a job is made) ────────────────────────


def check_password(path: Path, info: LockInfo, password: str) -> None:
    """Raise WrongPasswordError unless `password` opens the file. It tries that one password and gives
    no hint about how close it was."""
    if not info.needs_password:
        return
    if not password:
        raise WrongPasswordError("Type the file's password")
    if info.kind == "pdf":
        import pikepdf

        try:
            with pikepdf.open(path, password=password):
                pass
        except pikepdf.PasswordError as e:
            raise WrongPasswordError(WRONG) from e
    elif info.kind == "office":
        import msoffcrypto
        from msoffcrypto.exceptions import DecryptionError, InvalidKeyError

        try:
            with path.open("rb") as f:
                msoffcrypto.OfficeFile(f).load_key(password=password, verify_password=True)
        except (InvalidKeyError, DecryptionError) as e:
            raise WrongPasswordError(WRONG) from e
        except Exception as e:
            raise mt.ConversionError("Couldn't unlock that file") from e
    else:
        _check_zip_password(path, password)


def _check_zip_password(path: Path, password: str) -> None:
    import pyzipper

    with pyzipper.AESZipFile(path) as z:
        enc = [i for i in z.infolist() if i.flag_bits & 0x1 and not i.is_dir()]
        if not enc:
            return
        probe = min(enc, key=lambda i: i.file_size)
        z.setpassword(password.encode("utf-8"))
        try:
            with z.open(probe) as f:  # reading to the end also checks the CRC / AES authentication
                while f.read(1 << 16):
                    pass
        except (RuntimeError, zipfile.BadZipFile) as e:
            raise WrongPasswordError(WRONG) from e


# ── unlocking ─────────────────────────────────────────────────────────────────


def unlock(
    src: Path, out: Path, info: LockInfo, password: str, stem: str, guard: mt.Guard
) -> tuple[Path, str, str]:
    """Write the unlocked copy into `out`. Returns (path, display name, note)."""
    out.mkdir(parents=True, exist_ok=True)
    dst = out / "unlocked"
    guard.check()
    ext = info.ext
    if info.kind == "pdf":
        note = _unlock_pdf(src, dst, password)
    elif info.kind == "office":
        note = _unlock_office(src, dst, password)
        if ext in {"docx", "xlsx", "pptx"}:
            ext = _office_ext_of(dst, ext)
    else:
        note = _unlock_zip(src, dst, password, guard)
    guard.progress(99.0)
    if dst.stat().st_size > guard.max_bytes:
        dst.unlink(missing_ok=True)
        raise mt.LimitError(f"The unlocked file is larger than {mt._mb(guard.max_bytes)}")
    final = out / f"unlocked.{ext}"
    dst.rename(final)
    return final, f"{stem} (unlocked).{ext}", note


def _unlock_pdf(src: Path, dst: Path, password: str) -> str:
    import pikepdf

    try:
        with pikepdf.open(src, password=password) as pdf:
            pdf.save(dst, encryption=False)
    except pikepdf.PasswordError as e:
        raise WrongPasswordError(WRONG) from e
    except pikepdf.PdfError as e:
        raise mt.ConversionError("Couldn't unlock that PDF") from e
    try:  # an owner-only PDF opens without a password: all that was removed is its restrictions
        with pikepdf.open(src, password=""):
            return "Restrictions removed"
    except pikepdf.PasswordError:
        return "Password removed"


def _unlock_office(src: Path, dst: Path, password: str) -> str:
    import msoffcrypto
    from msoffcrypto.exceptions import DecryptionError, InvalidKeyError

    try:
        with src.open("rb") as f, dst.open("wb") as o:
            of = msoffcrypto.OfficeFile(f)
            of.load_key(password=password, verify_password=True)
            of.decrypt(o)
    except (InvalidKeyError, DecryptionError) as e:
        dst.unlink(missing_ok=True)
        raise WrongPasswordError(WRONG) from e
    except Exception as e:
        dst.unlink(missing_ok=True)
        raise mt.ConversionError("Couldn't unlock that file") from e
    return "Password removed"


def _office_ext_of(path: Path, fallback: str) -> str:
    """docx / xlsx / pptx for a decrypted new-format file, by what is inside."""
    try:
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
    except zipfile.BadZipFile:
        return fallback
    for prefix, ext in (("word/", "docx"), ("xl/", "xlsx"), ("ppt/", "pptx")):
        if any(n.startswith(prefix) for n in names):
            return ext
    return fallback


def _unlock_zip(src: Path, dst: Path, password: str, guard: mt.Guard) -> str:
    import pyzipper

    total = 0
    try:
        with pyzipper.AESZipFile(src) as zin, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
            zin.setpassword(password.encode("utf-8"))
            infos = _zip_infos(zin, guard.max_bytes)
            for n, i in enumerate(infos):
                guard.check()
                name = i.filename.replace("\\", "/")
                if i.is_dir():
                    zout.writestr(name, b"")
                    continue
                zi = zipfile.ZipInfo(name, date_time=i.date_time)
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.external_attr = 0o644 << 16  # a plain file: no symlink, no odd permissions
                with zin.open(i) as fin, zout.open(zi, "w", force_zip64=True) as fout:
                    while chunk := fin.read(1 << 16):
                        total += len(chunk)
                        if total > guard.max_bytes:  # declared sizes can lie: count what really comes out
                            raise mt.LimitError(f"This ZIP unpacks to more than {mt._mb(guard.max_bytes)}")
                        fout.write(chunk)
                guard.progress(5 + 90 * (n + 1) / len(infos))
    except RuntimeError as e:  # "Bad password for file ..."
        dst.unlink(missing_ok=True)
        raise WrongPasswordError(WRONG) from e
    except (zipfile.BadZipFile, NotImplementedError, EOFError) as e:
        dst.unlink(missing_ok=True)
        raise mt.ConversionError("Couldn't unlock that ZIP") from e
    except BaseException:
        dst.unlink(missing_ok=True)
        raise
    return "Password removed"
