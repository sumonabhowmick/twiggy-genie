"""Current weather per city from Open-Meteo (free, no API key).

Only the city-centre coordinates are sent: nothing about the user. Results are cached for 30 minutes,
and any failure (offline, timeout) simply returns None so suggestions fall back to time of day.
"""
import logging
import time

import httpx

from app.utils.distance import CITY_CENTERS

log = logging.getLogger(__name__)
_CACHE: dict[str, tuple[float, dict | None]] = {}
TTL_SECONDS = 30 * 60

# WMO weather codes -> short label
_CODES = [((0,), "clear sky"), ((1, 2), "partly cloudy"), ((3,), "overcast"), ((45, 48), "foggy"),
          ((51, 53, 55, 56, 57), "drizzle"), ((61, 63, 65, 66, 67, 80, 81, 82), "rain"),
          ((71, 73, 75, 77, 85, 86), "snow"), ((95, 96, 99), "thunderstorm")]


def _label(code: int) -> str:
    return next((label for codes, label in _CODES if code in codes), "clear sky")


def current(city: str) -> dict | None:
    if city not in CITY_CENTERS:
        return None
    hit = _CACHE.get(city)
    if hit and time.monotonic() - hit[0] < TTL_SECONDS:
        return hit[1]
    lat, lng = CITY_CENTERS[city]
    try:
        r = httpx.get("https://api.open-meteo.com/v1/forecast", timeout=3, params={
            "latitude": lat, "longitude": lng, "current": "temperature_2m,precipitation,weather_code,is_day"})
        r.raise_for_status()
        cur = r.json()["current"]
        code = int(cur.get("weather_code", 0))
        label = _label(code)
        data = {"temp_c": round(float(cur["temperature_2m"])), "condition": label,
                "rainy": label in ("drizzle", "rain", "thunderstorm") or float(cur.get("precipitation") or 0) > 0.2}
    except Exception as exc:  # network issues must never break ordering
        log.info("weather unavailable for %s: %s", city, exc)
        data = None
    _CACHE[city] = (time.monotonic(), data)
    return data


def describe(city: str) -> str | None:
    w = current(city)
    return f"{w['temp_c']}°C, {w['condition']}" if w else None
