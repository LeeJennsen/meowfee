"""Health checks and the web app itself."""

import hashlib
import logging
import re
import time
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from meowfee.api.deps import CtxDep, UserDep, has_app_header
from meowfee.core.errors import BadRequest, Forbidden
from meowfee.services import foods, learn, library, live, navigation, tomtom, weather
from meowfee.services import holidays as hol
from meowfee.services import news as newsmod
from meowfee.services import seasons as seasons_svc

router = APIRouter(tags=["system"])
STATIC = Path(__file__).resolve().parents[2] / "static"
log = logging.getLogger("meowfee.client")


def _build_id() -> str:
    """A fingerprint of the web app's files: changes with every deploy that changes them.
    An open tab compares it with its own and picks up the new version."""
    h = hashlib.sha256()
    for p in sorted(STATIC.rglob("*")):
        if p.is_file() and p.suffix in (".js", ".css", ".html"):
            h.update(str(p.relative_to(STATIC)).encode())
            h.update(p.read_bytes())
    return h.hexdigest()[:12]


BUILD = _build_id()


@router.get("/api/version", include_in_schema=False)
async def version():
    return JSONResponse({"build": BUILD}, headers={"Cache-Control": "no-store"})


class ClientErrorIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    message: Annotated[str, Field(max_length=500)] = ""
    stack: Annotated[str, Field(max_length=3000)] = ""
    where: Annotated[str, Field(max_length=200)] = ""
    build: Annotated[str, Field(max_length=20)] = ""
    agent: Annotated[str, Field(max_length=300)] = ""


_recent: dict[int, list[float]] = {}


@router.post("/api/client-errors", include_in_schema=False)
async def client_error(body: ClientErrorIn, request: Request, user: UserDep):
    """Something broke in someone's browser: written to the server log, so a button
    that "does nothing" leaves a trace. At most 20 a minute per person."""
    if not has_app_header(request):
        raise Forbidden("Missing request header")
    now = time.monotonic()
    seen = [t for t in _recent.get(user.id, []) if now - t < 60]
    if len(seen) < 20:
        seen.append(now)
        log.warning(
            "client error user=%s build=%s/%s at=%s agent=%s: %s\n%s",
            user.id, body.build, BUILD, body.where, body.agent, body.message, body.stack,
        )  # fmt: skip
    _recent[user.id] = seen
    return {"ok": True, "build": BUILD}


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


@router.get("/privacy", include_in_schema=False)
async def privacy():
    return FileResponse(STATIC / "legal" / "privacy.html")


@router.get("/terms", include_in_schema=False)
async def terms():
    return FileResponse(STATIC / "legal" / "terms.html")


@router.get("/privasi", include_in_schema=False)
async def privasi():
    """The privacy policy in Bahasa Melayu (the PDPA asks for the notice in both languages)."""
    return FileResponse(STATIC / "legal" / "privasi.html")


@router.get("/terma", include_in_schema=False)
async def terma():
    return FileResponse(STATIC / "legal" / "terma.html")


@router.get("/sw.js", include_in_schema=False)
async def service_worker():
    return FileResponse(STATIC / "sw.js", media_type="text/javascript")


@router.get("/.well-known/assetlinks.json", include_in_schema=False)
async def assetlinks(request: Request):
    """Digital Asset Links: lets the Android app (a Trusted Web Activity) open meowfee full screen."""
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


@router.get("/api/seasons")
async def get_seasons(user: UserDep, country: str = "MY"):
    """When the seasonal themes are on (Christmas, Chinese New Year, Hari Raya, Deepavali…)."""
    return await seasons_svc.calendar(re.sub(r"[^A-Za-z]", "", country)[:2] or "MY")


@router.get("/api/holidays/countries")
async def holiday_countries(user: UserDep):
    return hol.countries()


@router.get("/api/news")
async def get_news(
    user: UserDep,
    region: str = "",
    lang: str = "en",
    topic: str = "",
    q: str = "",
    fresh: bool = False,
    place: str = "",
):
    """Headlines for a country or the world (Google News RSS, cached; fetched by the server)."""
    if not region:
        region = (user.profile or {}).get("country") or "MY"
    return await newsmod.news(region, lang, topic, q, fresh, place[:60])


@router.get("/api/learn/onthisday")
async def learn_on_this_day(user: UserDep, month: int, day: int):
    """What happened on a date, who was born, and holidays (Wikipedia, cached)."""
    return await learn.on_this_day(month, day)


@router.get("/api/learn/discover")
async def learn_discover(user: UserDep, n: int = 6):
    """Random Wikipedia article summaries."""
    return {"items": await learn.discover(n)}


@router.get("/api/learn/quiz")
async def learn_quiz(user: UserDep, category: int = 0, difficulty: str = "", amount: int = 10):
    """Multiple-choice questions (Open Trivia DB)."""
    return {"items": await learn.quiz(category, difficulty, amount), "categories": learn.categories()}


@router.get("/api/library/search")
async def library_search(user: UserDep, shelf: str, q: str = "", sort: str = "popular", page: int = 1):
    """Free books, audiobooks, films and music (Internet Archive)."""
    return await library.search(shelf, q[:100], sort, page)


@router.get("/api/library/item/{ident}")
async def library_item(user: UserDep, ident: str):
    return await library.item(ident)


@router.get("/api/library/text/{ident}")
async def library_text(user: UserDep, ident: str):
    return await library.book_text(ident)


@router.get("/api/library/radio")
async def library_radio(user: UserDep, country: str = "", q: str = "", tag: str = ""):
    if not country and not q and not tag:
        country = (user.profile or {}).get("country") or "MY"
    return {"items": await library.radio(country, q[:60], tag[:30])}


@router.get("/api/food/search")
async def food_search(user: UserDep, q: str = ""):
    """Packaged foods from Open Food Facts (cached; Malaysian products first)."""
    return await foods.search(q)


@router.get("/api/nav/search")
async def nav_search(user: UserDep, q: str = "", lat: float | None = None, lng: float | None = None):
    """Places by name (OpenStreetMap Nominatim, cached), nearest the given point first."""
    if len(q.strip()) >= 2:
        navigation.allow(user.id, "search")
    places = await navigation.search(q, lat, lng)
    return {"unavailable": True} if places is None else {"places": places}


@router.get("/api/nav/route")
async def nav_route(
    user: UserDep,
    ctx: CtxDep,
    profile: str,
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    via: str = "",
    avoid: str = "",
):
    """Routes with turn-by-turn steps (OSRM, cached briefly). profile: driving, foot or cycling.
    via: up to 5 stops as "lat,lng;lat,lng"; avoid: toll, motorway, ferry (comma separated)."""
    navigation.allow(user.id, "route")
    return await navigation.route(
        profile, from_lat, from_lng, to_lat, to_lng, via, avoid, tomtom_key=ctx.settings.tomtom_key
    )


@router.get("/api/nav/traffic")
async def nav_traffic(user: UserDep, ctx: CtxDep, lat: float, lng: float):
    """Live traffic on the road nearest a point (TomTom Traffic Flow). Needs MEOWFEE_TOMTOM_KEY."""
    navigation.check_point(lat, lng)
    if not ctx.settings.tomtom_key:
        return {"unavailable": True}
    navigation.allow(user.id, "traffic")
    flow = await tomtom.flow(ctx.settings.tomtom_key, lat, lng)
    return {"unavailable": True} if flow is None else flow


@router.get("/api/nav/incidents")
async def nav_incidents(user: UserDep, ctx: CtxDep, w: float, s: float, e: float, n: float):
    """Accidents, jams, closures and road works in a box (TomTom Traffic Incidents)."""
    if not tomtom.bbox_ok(w, s, e, n):
        raise BadRequest("Zoom in to see traffic incidents")
    if not ctx.settings.tomtom_key:
        return {"unavailable": True}
    navigation.allow(user.id, "traffic")
    found = await tomtom.incidents(ctx.settings.tomtom_key, w, s, e, n)
    return {"unavailable": True} if found is None else {"incidents": found}


@router.get("/api/nav/along")
async def nav_along(user: UserDep, category: str, points: str, radius: int = 800):
    """Petrol, food, coffee, toilets, ATM, parking or EV charging near a route (Overpass, cached).
    points: 2-20 points sampled along the route as "lat,lng;lat,lng"."""
    navigation.allow(user.id, "along")
    return await navigation.along(category, points, radius)


@router.get("/api/weather")
async def get_weather(user: UserDep, lat: float, lng: float):
    """Forecast for a place (your own position, sent by your phone)."""
    return await weather.forecast(lat, lng)


@router.get("/api/weather/partner")
async def partner_weather(user: UserDep, ctx: CtxDep):
    """Your partner's weather, from the location they share (only if they share it)."""
    from meowfee.services.people import partner_of

    p = await partner_of(ctx, user)
    seen = await live.visible(ctx, p) if p else {}  # respects their sharing switches
    loc = seen.get("location")
    if not loc:
        return {"shared": False}
    return {"shared": True, "place": seen.get("place"), **await weather.forecast(loc["lat"], loc["lng"])}


@router.post("/api/alarms/{item_id}/snooze")
async def snooze_alarm(item_id: int, request: Request, user: UserDep, ctx: CtxDep, minutes: int = 0):
    """'Snooze' on a ringing alarm notification."""
    from meowfee.core.errors import NotFound
    from meowfee.core.time import utcnow
    from meowfee.db import Item

    if not has_app_header(request):
        raise Forbidden("Missing request header")
    row = await ctx.db.get(Item, item_id)
    if not row or row.kind != "alarm" or row.user_id != user.id:
        raise NotFound("Not found")
    from meowfee.core.errors import Conflict

    a = dict(row.data or {})
    if a.get("snoozes", 0) >= a.get("max_snooze", 3):
        raise Conflict("No snoozes left: time to get up!")
    mins = minutes or a.get("snooze_min") or 10
    row.data = {
        **a,
        "snooze": utcnow().timestamp() + max(1, min(mins, 60)) * 60,
        "snoozes": a.get("snoozes", 0) + 1,
    }
    row.updated_at = utcnow()
    await ctx.db.commit()
    return {"ok": True}
