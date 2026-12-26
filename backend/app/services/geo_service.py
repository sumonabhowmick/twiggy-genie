"""Pincode -> location (OpenStreetMap Nominatim, free, no key). Only the pincode is ever sent.

Results are cached in memory (Nominatim's policy asks for caching and at most ~1 request/second).
If the lookup fails, callers fall back to the city centre and mark the location as approximate.
"""
import logging
import threading
import time

import httpx

from app.utils.distance import CITY_CENTERS, PINCODE_PREFIXES, SERVICE_RADIUS_KM, haversine_km

log = logging.getLogger(__name__)
_CACHE: dict[str, dict | None] = {}
_LOCK = threading.Lock()
_last_call = [0.0]


def city_for_pincode(pincode: str) -> str | None:
    return next((city for city, prefixes in PINCODE_PREFIXES.items() if pincode.startswith(prefixes)), None)


def lookup(pincode: str) -> dict | None:
    """{pincode, city, area, latitude, longitude} or None if this pincode isn't in a served city."""
    city = city_for_pincode(pincode)
    if city is None:
        return None
    if pincode in _CACHE:
        return _CACHE[pincode]
    result = {"pincode": pincode, "city": city, "area": None, "latitude": CITY_CENTERS[city][0],
              "longitude": CITY_CENTERS[city][1], "precise": False}
    try:
        with _LOCK:  # be polite: one request per second
            wait = 1.0 - (time.monotonic() - _last_call[0])
            if wait > 0:
                time.sleep(wait)
            _last_call[0] = time.monotonic()
            r = httpx.get("https://nominatim.openstreetmap.org/search", timeout=5,
                          headers={"User-Agent": "TwiggyGenie/1.0 (demo food ordering app)"},
                          params={"postalcode": pincode, "country": "India", "format": "json", "limit": 1})
        r.raise_for_status()
        hits = r.json()
        if hits:
            lat, lng = float(hits[0]["lat"]), float(hits[0]["lon"])
            c = CITY_CENTERS[city]
            if haversine_km(lat, lng, c[0], c[1]) <= SERVICE_RADIUS_KM:
                parts = [p.strip() for p in hits[0].get("display_name", "").split(",")]
                area = next((p for p in parts[1:] if p and not p.isdigit() and "Corporation" not in p), None)
                result.update(latitude=lat, longitude=lng, area=area, precise=True)
    except Exception as exc:  # offline or rate-limited: keep the approximate city-centre location
        log.info("pincode lookup failed for %s: %s", pincode, exc)
    _CACHE[pincode] = result
    return result


_AREA_CACHE: dict[str, tuple[float, float] | None] = {}
AREA_MATCH_KM = 8.0  # the area result must be near the pincode, or we don't trust it


def locate_area(area: str, pincode: str, city: str, near: tuple[float, float]) -> tuple[float, float] | None:
    """Coordinates for "<area/road>, <city> <pincode>" (never the house number or the person's name).
    Returns None if not found or not close to the pincode's own location."""
    query = f"{area.strip()}, {city} {pincode}, India"
    if query in _AREA_CACHE:
        return _AREA_CACHE[query]
    result = None
    try:
        with _LOCK:
            wait = 1.0 - (time.monotonic() - _last_call[0])
            if wait > 0:
                time.sleep(wait)
            _last_call[0] = time.monotonic()
            r = httpx.get("https://nominatim.openstreetmap.org/search", timeout=5,
                          headers={"User-Agent": "TwiggyGenie/1.0 (demo food ordering app)"},
                          params={"q": query, "countrycodes": "in", "format": "json", "limit": 1})
        r.raise_for_status()
        hits = r.json()
        if hits:
            lat, lng = float(hits[0]["lat"]), float(hits[0]["lon"])
            if haversine_km(lat, lng, near[0], near[1]) <= AREA_MATCH_KM:
                result = (lat, lng)
    except Exception as exc:
        log.info("area lookup failed for %s: %s", query, exc)
    _AREA_CACHE[query] = result
    return result


# ----- detected location -> served or not, plus pincode and area -----
_REVERSE_CACHE: dict[tuple[float, float], dict] = {}


def reverse(lat: float, lng: float) -> dict:
    """Is a detected location in a city Twiggy serves, and which pincode/area is it?

    Served-or-not is decided here from the distance to the six cities (no outside call). The pincode and place name
    come from OpenStreetMap using the location ROUNDED to about 1 km, never the exact GPS spot.
    """
    from app.utils.distance import nearest_city
    city, km = nearest_city(lat, lng)
    served = km <= SERVICE_RADIUS_KM
    out = {"served": served, "city": city if served else None, "nearest_city": city, "distance_km": round(km),
           "pincode": None, "area": None, "place": None}
    key = (round(lat, 2), round(lng, 2))  # ~1.1 km grid: enough for a pincode, not an exact address
    if key in _REVERSE_CACHE:
        return {**out, **_REVERSE_CACHE[key]}
    found: dict = {}
    try:
        with _LOCK:
            wait = 1.0 - (time.monotonic() - _last_call[0])
            if wait > 0:
                time.sleep(wait)
            _last_call[0] = time.monotonic()
            r = httpx.get("https://nominatim.openstreetmap.org/reverse", timeout=5,
                          headers={"User-Agent": "TwiggyGenie/1.0 (demo food ordering app)"},
                          params={"lat": key[0], "lon": key[1], "format": "json", "zoom": 16, "addressdetails": 1})
        r.raise_for_status()
        a = r.json().get("address", {})
        place = a.get("city") or a.get("town") or a.get("state_district") or a.get("county") or a.get("state")
        found["place"] = place
        pin = (a.get("postcode") or "").replace(" ", "")
        if served and len(pin) == 6 and pin.isdigit() and city_for_pincode(pin) == city:
            found["pincode"] = pin
            found["area"] = a.get("suburb") or a.get("neighbourhood") or a.get("city_district") or a.get("road")
    except Exception as exc:  # offline or rate-limited: served/not-served still works, the user types the pincode
        log.info("reverse lookup failed: %s", exc)
    _REVERSE_CACHE[key] = found
    return {**out, **found}
