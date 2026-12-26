"""Allowlisted views of DB rows.

Everything returned to REST clients, MCP clients or the LLM goes through
these functions. Restaurant `description` is deliberately NOT included: it
is untrusted text (the dataset contains prompt injections) and no ordering
task needs it.
"""
from app.models import Dish, Restaurant, User
from app.services import delivery_service


def restaurant_summary(restaurant: Restaurant) -> dict:
    return {
        "restaurant_id": restaurant.id,
        "name": restaurant.name,
        "city": restaurant.city,
        "cuisine": restaurant.cuisine,
        "rating": restaurant.rating,
        "is_open": restaurant.is_open,
        "open_hours": restaurant.open_hours,
        "price_band": restaurant.price_band,
    }


def dish_view(dish: Dish, restaurant: Restaurant, user: User) -> dict:
    return {
        "dish_id": dish.id,
        "restaurant_id": dish.restaurant_id,
        "name": dish.name,
        "veg_type": dish.veg_type,
        "jain_friendly": dish.jain_friendly,
        "spice_level": dish.spice_level,
        "allergens": list(dish.allergens or []),
        "price": dish.price,
        "prep_minutes": dish.prep_minutes,
        "rating": dish.rating,
        "eta_minutes": delivery_service.eta_minutes(restaurant, user, dish.prep_minutes),
    }
