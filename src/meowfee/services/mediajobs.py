"""Media tool jobs: a small in-memory registry plus files on disk.

Why not a database table: jobs and their files are temporary (they are deleted after an hour), they only
make sense while this process is running a worker for them, and nothing else refers to them. A table
would need a migration, cleanup of rows *and* files, and recovery of half-finished jobs after a restart.
With a registry, a restart simply forgets the jobs and the startup wipe removes their folders, so the
disk and the registry can never disagree. (One server process is assumed, which is how Meowfee runs.)

One job runs at a time per server (an asyncio semaphore: first come, first served); each person may have
one job waiting in the queue. The work itself runs in a worker thread so the event loop never blocks.
"""

from __future__ import annotations

import asyncio
import logging
import secrets
import shutil
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from meowfee.config import Settings
from meowfee.core.errors import Conflict, NotFound

from . import mediatool as mt

log = logging.getLogger("meowfee.media")

MAX_STORED_PER_USER = 5  # finished or running jobs a person can keep at once (disk guard)


@dataclass
class Job:
    id: str
    user_id: int
    kind: str  # "download" | "convert" | "unlock"
    label: str  # the site (download) or the original file name (convert)
    to: str  # target format
    mode: str = ""  # download: audio | video
    status: str = "queued"  # queued | running | done | failed
    progress: float | None = None
    error: str | None = None
    name: str | None = None  # result file name shown to the person
    note: str = ""  # a short remark about the result ("Restrictions removed")
    path: Path | None = None
    size: int = 0
    dir: Path | None = None
    created: float = field(default_factory=time.time)
    finished: float | None = None
    expires: float | None = None
    cancelled: bool = False


class MediaJobs:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.root = Path(settings.media_dir) / "_tool"
        self.jobs: dict[str, Job] = {}
        self._sem: asyncio.Semaphore | None = None
        self._tasks: set[asyncio.Task] = set()
        # forget whatever a previous run left behind
        shutil.rmtree(self.root, ignore_errors=True)
        self.root.mkdir(parents=True, exist_ok=True)

    # ── limits ────────────────────────────────────────────────────────────────

    @property
    def max_bytes(self) -> int:
        return self.settings.media_max_mb * 1024 * 1024

    def guard_for(self, job: Job) -> mt.Guard:
        s = self.settings

        def progress(pct: float) -> None:
            job.progress = max(job.progress or 0.0, round(pct, 1))

        return mt.Guard(
            deadline=time.monotonic() + s.media_timeout_min * 60,
            max_bytes=self.max_bytes,
            max_audio_s=s.media_max_audio_min * 60,
            max_video_s=s.media_max_video_min * 60,
            progress=progress,
            cancelled=lambda: job.cancelled,
        )

    # ── registry ──────────────────────────────────────────────────────────────

    def purge(self) -> int:
        """Delete finished jobs (and their files) past their expiry. Returns how many."""
        now = time.time()
        gone = [j for j in self.jobs.values() if j.expires is not None and j.expires <= now]
        for j in gone:
            self._drop(j)
        return len(gone)

    def _drop(self, job: Job) -> None:
        job.cancelled = True
        self.jobs.pop(job.id, None)
        if job.dir:
            shutil.rmtree(job.dir, ignore_errors=True)

    def mine(self, user_id: int) -> list[Job]:
        self.purge()
        return sorted((j for j in self.jobs.values() if j.user_id == user_id), key=lambda j: -j.created)

    def get(self, user_id: int, job_id: str) -> Job:
        self.purge()
        j = self.jobs.get(job_id)
        if not j or j.user_id != user_id:  # someone else's job looks exactly like a missing one
            raise NotFound("Not found")
        return j

    def delete(self, user_id: int, job_id: str) -> None:
        self._drop(self.get(user_id, job_id))

    def check_room(self, user_id: int) -> None:
        """Raise Conflict when this person already has a job waiting, or too many files stored."""
        mine = self.mine(user_id)
        if any(j.status == "queued" for j in mine):
            raise Conflict("You already have a job waiting in line. Please wait for it to start.")
        if len(mine) >= MAX_STORED_PER_USER:
            raise Conflict(
                "You have too many files here. Delete some first (they also disappear by themselves)."
            )

    def new_job(self, user_id: int, kind: str, label: str, to: str, mode: str = "") -> Job:
        job = Job(id=secrets.token_urlsafe(16), user_id=user_id, kind=kind, label=label, to=to, mode=mode)
        job.dir = self.root / job.id
        job.dir.mkdir(parents=True)
        self.jobs[job.id] = job
        return job

    def position(self, job: Job) -> int:
        """1 = next in line (0 when not queued)."""
        if job.status != "queued":
            return 0
        ahead = [j for j in self.jobs.values() if j.status == "queued" and j.created <= job.created]
        return len(ahead)

    # ── running ───────────────────────────────────────────────────────────────

    def start(self, job: Job, work: Callable[[mt.Guard], tuple[Path, str]]) -> None:
        """Queue `work` (sync; returns (result path, display name)) and run it when it's this job's turn."""
        t = asyncio.get_running_loop().create_task(self._run(job, work))
        self._tasks.add(t)
        t.add_done_callback(self._tasks.discard)

    async def _run(self, job: Job, work: Callable[[mt.Guard], tuple[Path, str]]) -> None:
        if self._sem is None:
            self._sem = asyncio.Semaphore(1)
        async with self._sem:
            if job.cancelled:
                return
            job.status, job.progress = "running", 0.0
            try:
                path, name = await asyncio.to_thread(work, self.guard_for(job))
                if job.cancelled:
                    return
                job.path, job.name, job.size = path, name, path.stat().st_size
                job.status, job.progress = "done", 100.0
            except mt.Cancelled:
                return
            except mt.MediaError as e:
                job.status, job.error = "failed", str(e)
            except Exception:
                log.exception("media job %s failed", job.id)
                job.status, job.error = "failed", "Something went wrong while processing that."
            finally:
                if job.cancelled and job.dir:
                    shutil.rmtree(job.dir, ignore_errors=True)
        if job.status in ("done", "failed") and not job.cancelled:
            job.finished = time.time()
            job.expires = job.finished + self.settings.media_ttl_min * 60
            if job.status == "failed" and job.dir:  # nothing worth keeping
                for p in job.dir.iterdir():
                    if p.is_dir():
                        shutil.rmtree(p, ignore_errors=True)
                    else:
                        p.unlink(missing_ok=True)
            elif job.dir:
                for p in job.dir.glob("input*"):  # the uploaded original is no longer needed
                    p.unlink(missing_ok=True)

    # ── output ────────────────────────────────────────────────────────────────

    def out(self, job: Job) -> dict:
        return {
            "id": job.id,
            "kind": job.kind,
            "label": job.label,
            "mode": job.mode,
            "format": job.to,
            "status": job.status,
            "progress": job.progress,
            "position": self.position(job),
            "error": job.error,
            "name": job.name,
            "note": job.note,
            "size": job.size if job.status == "done" else None,
            "created_at": datetime.fromtimestamp(job.created, UTC).isoformat(),
            "expires_at": datetime.fromtimestamp(job.expires, UTC).isoformat() if job.expires else None,
        }
