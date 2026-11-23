"""The web app as a bundle for the Android app's over-the-air updates.

The Android app (Capacitor) ships a copy of static/ and runs it from the phone. When static/
changes on the server, the app downloads it as one .zip and switches to it on its next start,
so web changes reach phones without a new app release.

The version is a fingerprint of every file in static/, the same on every machine, so the copy
built into the app (CI writes it to static/bundle-version.json before packaging) and the server
agree when nothing changed. Run `python -m meowfee.appbundle --write` to write that file.

Standard library only: CI runs this before the app's dependencies are installed.
"""

from __future__ import annotations

import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

STATIC = Path(__file__).parent / "static"
VERSION_FILE = "bundle-version.json"  # generated, never part of the fingerprint
_ZIP_TIME = (1980, 1, 1, 0, 0, 0)  # fixed timestamps: the same files give the same zip


def files(root: Path = STATIC) -> list[tuple[str, Path]]:
    """(path inside the bundle, file) for every file shipped, sorted. Hidden files, caches and
    the generated version file are left out."""
    out = []
    for p in root.rglob("*"):
        rel = p.relative_to(root)
        if not p.is_file() or any(part.startswith(".") or part == "__pycache__" for part in rel.parts):
            continue
        if rel.as_posix() == VERSION_FILE:
            continue
        out.append((rel.as_posix(), p))
    return sorted(out)


def static_hash(root: Path = STATIC) -> str:
    """The bundle's version: a fingerprint of every file's path and bytes."""
    h = hashlib.sha256()
    for name, p in files(root):
        data = p.read_bytes()
        h.update(name.encode() + b"\0" + str(len(data)).encode() + b"\0")
        h.update(data)
    return h.hexdigest()[:16]


def build_zip(root: Path = STATIC, version: str | None = None) -> bytes:
    """static/ as a zip with index.html at its root, plus bundle-version.json (so the app knows
    which version it is running). Byte-for-byte the same for the same files."""
    version = version or static_hash(root)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        entries = [*files(root), (VERSION_FILE, None)]
        for name, p in sorted(entries, key=lambda e: e[0]):
            info = zipfile.ZipInfo(name, date_time=_ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            data = version_json(version) if p is None else p.read_bytes()
            z.writestr(info, data)
    return buf.getvalue()


def version_json(version: str) -> bytes:
    return (json.dumps({"version": version}) + "\n").encode()


def main(argv: list[str]) -> int:
    version = static_hash()
    if "--write" in argv:
        (STATIC / VERSION_FILE).write_bytes(version_json(version))
    print(version)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
