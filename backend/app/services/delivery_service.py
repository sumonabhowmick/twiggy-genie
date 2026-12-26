"""Delivery ETA and fee. One formula used everywhere (search, menu, cart, preview, order).

    travel_minutes = haversine_km * ROAD_DISTANCE_FACTOR / DELIVERY_SPEED_KMPH * 60
    eta_minutes    = prep_minutes + travel_minutes

For a multi-dish cart we use the MAXIMUM prep time (dishes are cooked in parallel).
This is a model, not real GPS tracking.
"""
import math

from app.config import get_settings
from app.models import Restaurant, User
from app.utils.distance import haversine_km


def distance_km(restaurant: Restaurant, user: User) -> float:
    return haversine_km(restaurant.lat, restaurant.lng, user.latitude, user.longitude)


def travel_minutes(restaurant: Restaurant, user: User) -> int:
    settings = get_settings()
    road_km = distance_km(restaurant, user) * settings.road_distance_factor
    return math.ceil(road_km / settings.delivery_speed_kmph * 60)


def eta_minutes(restaurant: Restaurant, user: User, prep_minutes: int) -> int:
    return prep_minutes + travel_minutes(restaurant, user)


def out_of_area_message(restaurant: Restaurant, user: User) -> str | None:
    """Restaurants deliver only within their own city."""
    if restaurant.city != user.city:
        return f"{restaurant.name} is in {restaurant.city} and doesn't deliver to {user.city}."
    return None


def delivery_fee(has_items: bool) -> int:
    return get_settings().delivery_fee if has_items else 0
