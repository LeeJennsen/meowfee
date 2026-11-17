"""Weather shaping, caching and the partner route (no network)."""

import asyncio

from meowfee.services import weather

RAW = {
    "timezone": "Asia/Kuala_Lumpur",
    "current": {
        "temperature_2m": 31.2,
        "apparent_temperature": 36,
        "relative_humidity_2m": 70,
        "weather_code": 95,
        "wind_speed_10m": 9,
        "precipitation": 1.2,
        "is_day": 1,
    },
    "hourly": {
        "time": ["2026-11-15T14:00"],
        "temperature_2m": [31],
        "precipitation_probability": [80],
        "weather_code": [61],
    },
    "daily": {
        "time": ["2026-11-15"],
        "weather_code": [95],
        "temperature_2m_max": [33],
        "temperature_2m_min": [24],
        "precipitation_probability_max": [90],
        "uv_index_max": [11],
        "sunrise": ["2026-11-15T07:02"],
        "sunset": ["2026-11-15T19:01"],
    },
}


def test_shape():
    d = weather.shape(RAW)
    assert d["now"]["emoji"] == "⛈️" and d["now"]["temp"] == 31.2
    assert d["days"][0]["sunrise"] == "07:02" and d["days"][0]["rain"] == 90
    assert d["hours"][0] == {"time": "14:00", "emoji": "🌦️", "words": "Light rain", "temp": 31, "rain": 80}


def test_cache_and_outage(monkeypatch):
    weather._cache.clear()
    calls = []
    monkeypatch.setattr(weather, "_fetch", lambda lat, lng: calls.append((lat, lng)) or RAW)
    asyncio.run(weather.forecast(3.1412, 101.6865))
    asyncio.run(weather.forecast(3.1398, 101.6871))  # same ~1 km square: cached
    assert calls == [(3.14, 101.69)]
    weather._cache.clear()

    def boom(lat, lng):
        raise OSError("down")

    monkeypatch.setattr(weather, "_fetch", boom)
    assert asyncio.run(weather.forecast(1.3, 103.8)) == {"unavailable": True}


def test_partner_weather_needs_shared_location(pair):
    a, _b = pair
    assert a.get("/api/weather/partner").json() == {"shared": False}
    assert a.get("/api/weather?lat=200&lng=0").status_code == 400
