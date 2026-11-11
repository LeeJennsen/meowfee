"""Health checks and the web app itself."""

from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, JSONResponse

router = APIRouter(tags=["system"])
STATIC = Path(__file__).resolve().parents[2] / "static"


@router.get("/healthz", include_in_schema=False)
async def healthz():
    """Liveness: the process is up."""
    return {"ok": True}


@router.get("/readyz", include_in_schema=False)
async def readyz(request: Request):
    """Readiness: the database (and Redis, if used) answer."""
    st = request.app.state
    checks = {}
    try:
        await st.db.ping()
        checks["database"] = "ok"
    except Exception as e:
        checks["database"] = f"error: {type(e).__name__}"
    if st.redis is not None:
        try:
            await st.redis.ping()
            checks["redis"] = "ok"
        except Exception as e:
            checks["redis"] = f"error: {type(e).__name__}"
    ok = all(v == "ok" for v in checks.values())
    return JSONResponse({"ok": ok, **checks}, status_code=200 if ok else 503)


@router.get("/", include_in_schema=False)
async def index():
    return FileResponse(STATIC / "index.html")


@router.get("/sw.js", include_in_schema=False)
async def service_worker():
    return FileResponse(STATIC / "sw.js", media_type="text/javascript")
