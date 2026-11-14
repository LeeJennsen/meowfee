"""Health checks and the web app itself."""

from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, JSONResponse

from voi.api.deps import UserDep
from voi.services import foods
from voi.services import holidays as hol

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


@router.get("/.well-known/assetlinks.json", include_in_schema=False)
async def assetlinks(request: Request):
    """Digital Asset Links: lets the Android app (a Trusted Web Activity) open voi full screen."""
    st = request.app.state.settings
    fingerprints = [f.strip().upper() for f in (st.android_cert_sha256 or "").split(",") if f.strip()]
    if not st.android_package or not fingerprints:
        return JSONResponse([])
    return JSONResponse([{
        "relation": ["delegate_permission/common.handle_all_urls"],
        "target": {
            "namespace": "android_app",
            "package_name": st.android_package,
            "sha256_cert_fingerprints": fingerprints,
        },
    }])  # fmt: skip


@router.get("/api/holidays")
async def get_holidays(user: UserDep, country: str = "MY", year: int | None = None):
    """Public holidays and observances for a country (cached Google holiday calendars)."""
    return await hol.holidays(country, year)


@router.get("/api/holidays/countries")
async def holiday_countries(user: UserDep):
    return hol.countries()


@router.get("/api/food/search")
async def food_search(user: UserDep, q: str = ""):
    """Packaged foods from Open Food Facts (cached; Malaysian products first)."""
    return await foods.search(q)
