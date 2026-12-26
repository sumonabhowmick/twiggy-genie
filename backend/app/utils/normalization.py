"""Normalisation of user-supplied values (allergens, diets, cities).

Users type "peanuts", "Tree Nuts", "milk", "Bangalore". The dataset uses
canonical tokens. Everything safety-related goes through these functions.
"""
import re

CANONICAL_ALLERGENS = {"dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"}

ALLERGEN_ALIASES: dict[str, str] = {
    "peanuts": "peanut", "groundnut": "peanut", "groundnuts": "peanut", "moongphali": "peanut",
    "tree nut": "tree_nut", "tree nuts": "tree_nut", "treenut": "tree_nut", "treenuts": "tree_nut",
    "cashew": "tree_nut", "cashews": "tree_nut",
    "almond": "tree_nut", "almonds": "tree_nut", "kaju": "tree_nut", "badam": "tree_nut",
    "milk": "dairy", "lactose": "dairy", "cheese": "dairy", "paneer": "dairy", "butter": "dairy",
    "ghee": "dairy", "cream": "dairy", "curd": "dairy", "dahi": "dairy",
    "wheat": "gluten", "maida": "gluten", "atta": "gluten",
    "soya": "soy", "soybean": "soy", "soybeans": "soy", "soy sauce": "soy",
    "eggs": "egg", "anda": "egg",
    "prawn": "shellfish", "prawns": "shellfish", "shrimp": "shellfish", "crab": "shellfish",
    "lobster": "shellfish", "seafood": "shellfish",
}

# Words that mean more than one canonical allergen (safer to block both).
ALLERGEN_GROUPS: dict[str, list[str]] = {"nuts": ["peanut", "tree_nut"], "nut": ["peanut", "tree_nut"]}

CITY_ALIASES = {
    "bangalore": "Bengaluru", "bengaluru": "Bengaluru", "bombay": "Mumbai", "mumbai": "Mumbai",
    "delhi": "Delhi", "new delhi": "Delhi", "hyderabad": "Hyderabad", "chennai": "Chennai",
    "madras": "Chennai", "pune": "Pune", "poona": "Pune",
}

DIET_ALIASES = {
    "veg": "veg", "vegetarian": "veg", "jain": "jain", "eggetarian": "eggetarian",
    "egg": "eggetarian", "nonveg": "nonveg", "non-veg": "nonveg", "non veg": "nonveg",
    "non-vegetarian": "nonveg", "nonvegetarian": "nonveg",
}


def _clean(value: str) -> str:
    return re.sub(r"[\s\-]+", " ", value.strip().lower()).replace("_", " ")


def normalize_allergen(value: str) -> str | None:
    """Map a free-text allergen to its canonical token, or None if unknown."""
    cleaned = _clean(value)
    if not cleaned:
        return None
    underscored = cleaned.replace(" ", "_")
    if underscored in CANONICAL_ALLERGENS:
        return underscored
    return ALLERGEN_ALIASES.get(cleaned)


def normalize_allergens(values: list[str] | None) -> list[str]:
    """Canonical, de-duplicated, sorted. Unknown values are kept (lower-cased) so they
    are never silently dropped: an unknown allergen simply matches no dish."""
    result: set[str] = set()
    for value in values or []:
        group = ALLERGEN_GROUPS.get(_clean(value))
        if group:
            result.update(group)
            continue
        canonical = normalize_allergen(value)
        result.add(canonical or _clean(value).replace(" ", "_"))
    result.discard("")
    return sorted(result)


def normalize_city(value: str | None) -> str | None:
    if not value:
        return None
    return CITY_ALIASES.get(_clean(value), value.strip().title())


def normalize_diet(value: str | None) -> str | None:
    if not value:
        return None
    return DIET_ALIASES.get(_clean(value))
