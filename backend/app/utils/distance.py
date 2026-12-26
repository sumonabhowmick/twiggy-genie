"""Geography helpers: haversine distance and documented city-centre coordinates."""
import math

# Used for eval users and any user without precise coordinates.
# Approximate well-known city centres (documented in README).
CITY_CENTERS: dict[str, tuple[float, float]] = {
    "Bengaluru": (12.9716, 77.5946),  # MG Road
    "Mumbai": (19.0760, 72.8777),
    "Delhi": (28.6139, 77.2090),  # Connaught Place
    "Hyderabad": (17.3850, 78.4867),
    "Chennai": (13.0827, 80.2707),
    "Pune": (18.5204, 73.8567),
}

EARTH_RADIUS_KM = 6371.0


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance between two lat/lng points in kilometres."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(h))


SERVICE_RADIUS_KM = 40.0  # we deliver within this distance of a city centre

# First two digits of Indian pincodes per city (Delhi: 11, Mumbai: 40, Pune: 41, Hyderabad: 50, Bengaluru: 56, Chennai: 60).
PINCODE_PREFIXES: dict[str, tuple[str, ...]] = {
    "Bengaluru": ("56",), "Mumbai": ("40",), "Delhi": ("11",), "Hyderabad": ("50",), "Chennai": ("60",), "Pune": ("41",),
}


def nearest_city(lat: float, lng: float) -> tuple[str, float]:
    """The served city closest to a point, and how far away it is (km)."""
    return min(((city, haversine_km(lat, lng, c[0], c[1])) for city, c in CITY_CENTERS.items()), key=lambda x: x[1])
