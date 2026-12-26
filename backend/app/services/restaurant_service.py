"""Restaurant search and menus.

Search is dish-driven: a restaurant matches only if it has at least one
dish that passes every filter and the user's safety constraints. All
filtering is deterministic, so the LLM only ever sees real, eligible IDs.
"""
import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import Cart, Dish, Restaurant, User
from app.services import delivery_service, guardrail_service
from app.services.errors import TwiggyError
from app.services.serializers import dish_view, restaurant_summary
from app.utils.normalization import normalize_city

STOPWORDS = {
    "a", "an", "the", "some", "something", "food", "dish", "dishes", "please", "order", "get", "me",
    "i", "want", "for", "from", "of", "and", "with", "any", "khana", "chahiye", "restaurant", "near",
    # descriptive / meal words: not dish names, so they must not filter the search
    "light", "lunch", "dinner", "breakfast", "meal", "snack", "spicy", "mild", "tasty", "nice", "good", "best",
    "cheap", "quick", "fast", "jain", "veg", "vegetarian", "nonveg", "free", "option", "item",
    # Hinglish filler words, e.g. "mujhe kuch spicy chahiye", "koi accha sa khana do"
    "mujhe", "muje", "kuch", "kuchh", "koi", "kya", "hai", "hain", "ho", "do", "dena", "dedo", "de", "chaiye",
    "chahie", "mein", "ka", "ki", "ke", "ko", "se", "aur", "ya", "sa", "si", "wala", "wali", "acha", "accha",
    "achha", "bhai", "yaar", "jaldi", "thoda", "abhi", "andar", "under", "upar", "tak", "teekha", "tikha",
    "masaledar", "garam", "thanda", "sasta", "bhook", "lagi", "nashta", "raat", "dopahar", "shaam",
}


NON_CUISINE_WORDS = {"veg", "vegetarian", "pure veg", "non veg", "non-veg", "nonveg", "jain", "eggetarian", "egg",
                     "indian", "any", "all", "food", "spicy", "healthy food", "khana"}


@dataclass
class SearchFilters:
    query: str | None = None
    city: str | None = None
    cuisine: str | None = None
    diet: str | None = None  # can only tighten the profile diet
    allergens: list[str] | None = None  # extra allergens to exclude
    jain_only: bool = False
    max_price: int | None = None
    min_rating: float | None = None
    max_eta_minutes: int | None = None
    min_spice_level: int | None = None
    max_spice_level: int | None = None
    include_closed: bool = False
    limit: int = 10
    dishes_per_restaurant: int = 5


def _stem(word: str) -> str:
    word = word.lower()
    return word[:-1] if len(word) > 3 and word.endswith("s") else word


def _tokens(text: str) -> list[str]:
    return [_stem(w) for w in re.findall(r"[a-zA-Z]+", text)]


def _query_terms(query: str | None) -> list[str]:
    if not query:
        return []
    return [t for t in _tokens(query) if t not in STOPWORDS]


# Everyday and Hinglish words for food in the dataset. A query word matches if it, or any word it stands for,
# prefix-matches the dish/restaurant/cuisine text ("sweet" finds Desserts, "chawal" finds rice dishes).
_SWEET = ["dessert", "gulab", "rasmalai", "custard", "brownie", "chikki"]
SYNONYMS: dict[str, list[str]] = {
    "sweet": _SWEET, "sweets": _SWEET, "meetha": _SWEET, "mitha": _SWEET, "meethi": _SWEET, "mithai": _SWEET,
    "dessert": ["dessert"], "desert": ["dessert"], "chocolate": ["brownie"], "cake": ["brownie"],
    "chawal": ["rice", "biryani"], "anda": ["egg"], "ande": ["egg"], "murgh": ["chicken"], "murga": ["chicken"],
    "machli": ["fish"], "machhli": ["fish"], "macchi": ["fish"], "jhinga": ["prawn"], "prawns": ["prawn"],
    "biriyani": ["biryani"], "briyani": ["biryani"], "noodle": ["noodles"], "salad": ["salad"],
    "chaat": ["chaat", "puri", "bhel", "dabeli", "sprouts"], "south": ["south"], "dosai": ["dosa"],
    "roll": ["roll"], "wrap": ["roll"], "curd": ["curd"], "seafood": ["seafood", "fish", "prawn", "crab"],
}


def _matches_query(terms: list[str], dish: Dish, restaurant: Restaurant) -> bool:
    """Every meaningful query word (or a word it stands for) must prefix-match the dish/restaurant/cuisine text."""
    if not terms:
        return True
    haystack = _tokens(f"{dish.name} {restaurant.name} {restaurant.cuisine}")
    return all(any(h.startswith(alt) for alt in [t, *SYNONYMS.get(t, [])] for h in haystack) for t in terms)


def _user_cart(db: Session, user: User) -> Cart | None:
    return db.scalar(select(Cart).where(Cart.user_id == user.id, Cart.is_active.is_(True)))


def search(db: Session, user: User, filters: SearchFilters) -> dict:
    constraints = guardrail_service.tighten(
        guardrail_service.effective_constraints(user, _user_cart(db, user)),
        diet="jain" if filters.jain_only else filters.diet,
        allergens=filters.allergens,
    )
    city = normalize_city(filters.city) or user.city
    terms = _query_terms(filters.query)
    limit = max(1, min(filters.limit, 25))

    stmt = select(Dish).join(Restaurant).options(joinedload(Dish.restaurant)).where(Restaurant.city == city)
    if not filters.include_closed:
        stmt = stmt.where(Restaurant.is_open.is_(True))
    cuisine = (filters.cuisine or "").strip()
    # Agents sometimes put a diet or a generic word in `cuisine` ("veg", "indian", "any"). Diet is enforced
    # separately, so such values must not wipe out every result.
    if cuisine.lower() in NON_CUISINE_WORDS:
        cuisine = ""
    if cuisine:
        stmt = stmt.where(Restaurant.cuisine.ilike(f"%{cuisine}%"))
    if filters.max_price is not None:
        stmt = stmt.where(Dish.price <= filters.max_price)
    if filters.min_rating is not None:
        stmt = stmt.where(Restaurant.rating >= filters.min_rating)
    if filters.min_spice_level is not None:
        stmt = stmt.where(Dish.spice_level >= filters.min_spice_level)
    if filters.max_spice_level is not None:
        stmt = stmt.where(Dish.spice_level <= filters.max_spice_level)

    candidates = list(db.scalars(stmt).unique())
    match_mode = "all_terms"
    if terms and not any(_matches_query(terms, d, d.restaurant) for d in candidates):
        match_mode = "any_term"  # nothing matched every word: fall back to any single word

    grouped: dict[str, dict] = {}
    excluded_for_safety = 0
    for dish in candidates:
        restaurant = dish.restaurant
        if match_mode == "all_terms" and not _matches_query(terms, dish, restaurant):
            continue
        if match_mode == "any_term" and not any(_matches_query([t], dish, restaurant) for t in terms):
            continue
        if not guardrail_service.is_eligible(dish, constraints):
            excluded_for_safety += 1
            continue
        view = dish_view(dish, restaurant, user)
        if filters.max_eta_minutes is not None and view["eta_minutes"] > filters.max_eta_minutes:
            continue
        # A cart total includes the delivery fee, so a dish alone can't exceed the budget.
        if constraints.budget is not None and dish.price + delivery_service.delivery_fee(True) > constraints.budget:
            continue
        entry = grouped.setdefault(restaurant.id, {
            **restaurant_summary(restaurant),
            "distance_km": round(delivery_service.distance_km(restaurant, user), 1),
            "delivers_to_user": restaurant.city == user.city,
            "matching_dishes": [],
        })
        entry["matching_dishes"].append(view)

    results = []
    for entry in grouped.values():
        dishes = sorted(entry["matching_dishes"], key=lambda d: (-d["rating"], d["price"]))
        entry["matching_dish_count"] = len(dishes)
        entry["matching_dishes"] = dishes[: filters.dishes_per_restaurant]
        entry["min_eta_minutes"] = min(d["eta_minutes"] for d in dishes)
        results.append(entry)
    results.sort(key=lambda r: (-r["rating"], r["min_eta_minutes"]))

    return {
        "city": city,
        "applied_constraints": {
            "diet": constraints.diet,
            "excluded_allergens": sorted(constraints.allergens),
            "max_cart_total": constraints.budget,
        },
        "query_match": match_mode if terms else "no_query",
        "total_restaurants": len(results),
        "excluded_dishes_for_safety": excluded_for_safety,
        "restaurants": results[:limit],
        "note": (guardrail_service.ALLERGEN_DISCLAIMER if city == user.city else
                 f"These restaurants are in {city} and don't deliver to the user in {user.city} (delivers_to_user=false): "
                 f"their dishes can't be added to the cart. Search without a city to see {user.city} restaurants. "
                 + guardrail_service.ALLERGEN_DISCLAIMER),
    }


def get_restaurant(db: Session, restaurant_id: str) -> Restaurant:
    restaurant = db.get(Restaurant, (restaurant_id or "").strip().upper())
    if restaurant is None:
        raise TwiggyError("RESTAURANT_NOT_FOUND", f"No restaurant with id {restaurant_id!r}.")
    return restaurant


def get_menu(
    db: Session,
    user: User,
    restaurant_id: str,
    *,
    query: str | None = None,
    max_price: int | None = None,
    max_eta_minutes: int | None = None,
    min_spice_level: int | None = None,
    max_spice_level: int | None = None,
    include_ineligible: bool = False,
    limit: int = 25,
) -> dict:
    """Menu for one restaurant. By default only dishes the user can safely order are returned.
    With include_ineligible, unsafe dishes are listed but marked eligible=false with reasons."""
    restaurant = get_restaurant(db, restaurant_id)
    constraints = guardrail_service.effective_constraints(user, _user_cart(db, user))
    terms = _query_terms(query)

    dishes, hidden = [], 0
    for dish in sorted(restaurant.dishes, key=lambda d: d.id):
        if not _matches_query(terms, dish, restaurant):
            continue
        if max_price is not None and dish.price > max_price:
            continue
        if min_spice_level is not None and dish.spice_level < min_spice_level:
            continue
        if max_spice_level is not None and dish.spice_level > max_spice_level:
            continue
        view = dish_view(dish, restaurant, user)
        if max_eta_minutes is not None and view["eta_minutes"] > max_eta_minutes:
            continue
        violations = guardrail_service.dish_violations(dish, constraints)
        if violations and not include_ineligible:
            hidden += 1
            continue
        far = delivery_service.out_of_area_message(restaurant, user)
        view["eligible"] = not violations and restaurant.is_open and not far
        view["safe_for_you"] = not violations  # diet/allergy only; closed or out-of-city is reported separately
        view["ineligible_reasons"] = [v["message"] for v in violations] + (
            [] if restaurant.is_open else ["Restaurant is closed."]
        ) + ([far] if far else [])
        dishes.append(view)

    return {
        "restaurant": {
            **restaurant_summary(restaurant),
            "distance_km": round(delivery_service.distance_km(restaurant, user), 1),
        },
        "applied_constraints": {"diet": constraints.diet, "excluded_allergens": sorted(constraints.allergens)},
        "dishes": dishes[: max(1, min(limit, 25))],
        "hidden_ineligible_dishes": hidden,
        "accepting_orders": restaurant.is_open and restaurant.city == user.city,
        "unavailable_reason": ("Closed right now." if not restaurant.is_open
                               else delivery_service.out_of_area_message(restaurant, user)),
        "note": guardrail_service.ALLERGEN_DISCLAIMER,
    }


def city_directory(db: Session, user: User, city: str | None = None) -> dict:
    """Every restaurant in the city, open or closed, with how many dishes fit this user's profile.
    Lets the web app explain why a restaurant isn't in the filtered list (never hides it silently)."""
    city = normalize_city(city) or user.city
    constraints = guardrail_service.effective_constraints(user, _user_cart(db, user))
    restaurants = db.scalars(select(Restaurant).where(Restaurant.city == city).options(joinedload(Restaurant.dishes))).unique().all()
    out = []
    for r in sorted(restaurants, key=lambda r: r.id):
        safe = [d for d in r.dishes if not guardrail_service.dish_violations(d, constraints)]
        out.append({**restaurant_summary(r), "dish_count": len(r.dishes), "safe_dish_count": len(safe),
                    "top_dishes": [d.name for d in sorted(r.dishes, key=lambda d: -d.rating)[:3]]})
    return {"city": city, "total": len(out), "open": sum(1 for r in out if r["is_open"]), "restaurants": out}
