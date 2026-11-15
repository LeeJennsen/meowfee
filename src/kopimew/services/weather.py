"""Weather from Open-Meteo (free, no key), fetched and cached by this server: phones
never contact it, and your partner's weather is looked up here from the location they
share, so their coordinates never leave the server."""

from __future__ import annotations

import asyncio
import json
import time
import urllib.parse
import urllib.request
from typing import Any

from kopimew.core.errors import BadRequest

URL = "https://api.open-meteo.com/v1/forecast?"
PARAMS = {
    "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation,is_day",
    "hourly": "temperature_2m,precipitation_probability,weather_code",
    "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset",
    "timezone": "auto", "forecast_days": 7, "forecast_hours": 24,
}  # fmt: skip
TTL = 15 * 60
_cache: dict[tuple[float, float], tuple[float, dict[str, Any]]] = {}

# WMO weather codes -> (emoji, words)
CODES = {
    0: ("☀️", "Clear"), 1: ("🌤️", "Mostly clear"), 2: ("⛅", "Partly cloudy"), 3: ("☁️", "Cloudy"),
    45: ("🌫️", "Fog"), 48: ("🌫️", "Fog"), 51: ("🌦️", "Light drizzle"), 53: ("🌦️", "Drizzle"), 55: ("🌧️", "Heavy drizzle"),
    61: ("🌦️", "Light rain"), 63: ("🌧️", "Rain"), 65: ("🌧️", "Heavy rain"), 80: ("🌦️", "Showers"), 81: ("🌧️", "Showers"),
    82: ("⛈️", "Violent showers"), 95: ("⛈️", "Thunderstorm"), 96: ("⛈️", "Thunderstorm, hail"), 99: ("⛈️", "Thunderstorm, hail"),
    71: ("🌨️", "Light snow"), 73: ("🌨️", "Snow"), 75: ("❄️", "Heavy snow"),
}  # fmt: skip


def describe(code: int | None) -> dict[str, str]:
    emoji, words = CODES.get(int(code or 0), ("🌡️", "Weather"))
    return {"emoji": emoji, "words": words}


def shape(d: dict[str, Any]) -> dict[str, Any]:
    c, day, hr = d.get("current") or {}, d.get("daily") or {}, d.get("hourly") or {}
    days = [
        {"date": t, **describe(day["weather_code"][i]), "max": day["temperature_2m_max"][i], "min": day["temperature_2m_min"][i],
         "rain": day["precipitation_probability_max"][i], "uv": day["uv_index_max"][i],
         "sunrise": day["sunrise"][i][-5:], "sunset": day["sunset"][i][-5:]}
        for i, t in enumerate(day.get("time") or [])
    ]  # fmt: skip
    hours = [
        {"time": t[-5:], **describe(hr["weather_code"][i]), "temp": hr["temperature_2m"][i], "rain": hr["precipitation_probability"][i]}
        for i, t in enumerate(hr.get("time") or [])
    ]  # fmt: skip
    return {
        "now": {**describe(c.get("weather_code")), "temp": c.get("temperature_2m"), "feels": c.get("apparent_temperature"),
                "humidity": c.get("relative_humidity_2m"), "wind": c.get("wind_speed_10m"), "rain_mm": c.get("precipitation"),
                "day": bool(c.get("is_day", 1))},
        "hours": hours, "days": days, "timezone": d.get("timezone"),
    }  # fmt: skip


def _fetch(lat: float, lng: float) -> dict[str, Any]:
    url = URL + urllib.parse.urlencode({"latitude": lat, "longitude": lng, **PARAMS})
    req = urllib.request.Request(url, headers={"User-Agent": "kopimew-homelab/1.0"})  # noqa: S310 (fixed https URL)
    with urllib.request.urlopen(req, timeout=8) as r:  # noqa: S310
        return json.loads(r.read(1024 * 1024))


async def forecast(lat: float, lng: float) -> dict[str, Any]:
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise BadRequest("Bad coordinates")
    key = (round(lat, 2), round(lng, 2))  # ~1 km: nearby requests share one lookup
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    try:
        data = shape(await asyncio.to_thread(_fetch, *key))
    except Exception:
        if hit:
            return {**hit[1], "stale": True}
        return {"unavailable": True}
    _cache[key] = (time.time(), data)
    if len(_cache) > 300:
        for k in sorted(_cache, key=lambda k: _cache[k][0])[:60]:
            _cache.pop(k, None)
    return data
