"""Where uploaded files live. Local disk by default; swap in object storage by
implementing the same three methods."""

from __future__ import annotations

import asyncio
import contextlib
from pathlib import Path
from typing import Protocol


class MediaStorage(Protocol):
    async def save(self, name: str, data: bytes) -> None: ...
    async def delete(self, name: str) -> None: ...
    def path(self, name: str) -> Path | None: ...


class LocalStorage:
    def __init__(self, root: Path) -> None:
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def _p(self, name: str) -> Path:
        if not name or "/" in name or "\\" in name or name.startswith("."):
            raise ValueError("bad media name")
        # Two-level fan-out keeps directories small.
        return self.root / name[:2] / name

    async def save(self, name: str, data: bytes) -> None:
        p = self._p(name)
        await asyncio.to_thread(p.parent.mkdir, parents=True, exist_ok=True)
        tmp = p.with_suffix(p.suffix + ".tmp")
        await asyncio.to_thread(tmp.write_bytes, data)
        await asyncio.to_thread(tmp.replace, p)  # atomic: never a half-written file

    async def delete(self, name: str) -> None:
        with contextlib.suppress(ValueError):
            await asyncio.to_thread(self._p(name).unlink, True)

    def path(self, name: str) -> Path | None:
        try:
            p = self._p(name)
        except ValueError:
            return None
        return p if p.is_file() else None
