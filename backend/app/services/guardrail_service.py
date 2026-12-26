"""Deterministic safety rules: diet, allergens, budget.

This is the ONLY place these rules are defined. Search, menu, cart, preview
and place all call it, so the LLM can never route around them.
"""
from dataclasses import dataclass, field

from app.models import Cart, Dish, User
from app.utils.normalization import normalize_allergens, normalize_diet

# Strictest first. A request may move a user down this list (stricter), never up.
DIET_STRICTNESS = {"jain": 3, "veg": 2, "eggetarian": 1, "nonveg": 0}

DIET_LABELS = {"jain": "Jain", "veg": "vegetarian", "eggetarian": "eggetarian", "nonveg": "non-vegetarian"}


@dataclass(frozen=True)
class Constraints:
    """The effective rules for one user right now = profile tightened by request constraints."""

    diet: str
    allergens: frozenset[str]
    budget: int | None  # explicit request budget (hard limit on cart TOTAL), if any
    default_budget: int  # profile preference (soft: needs acknowledgement to exceed)
    notes: list[str] = field(default_factory=list, compare=False)


def stricter_diet(a: str | None, b: str | None) -> str:
    """Return whichever diet is stricter. Unknown or None values are ignored."""
    a, b = normalize_diet(a), normalize_diet(b)
    candidates = [d for d in (a, b) if d in DIET_STRICTNESS]
    if not candidates:
        return "nonveg"
    return max(candidates, key=lambda d: DIET_STRICTNESS[d])


def effective_constraints(user: User, cart: Cart | None = None) -> Constraints:
    """Profile is the baseline. Cart-level request constraints can only add restrictions."""
    diet = user.diet
    allergens = set(normalize_allergens(user.allergens))
    budget = None
    if cart is not None:
        diet = stricter_diet(diet, cart.request_diet)
        allergens |= set(normalize_allergens(cart.request_allergens))
        budget = cart.request_budget
    return Constraints(diet=diet, allergens=frozenset(allergens), budget=budget, default_budget=user.default_budget)


def tighten(
    constraints: Constraints,
    *,
    diet: str | None = None,
    allergens: list[str] | None = None,
    budget: int | None = None,
) -> Constraints:
    """Apply per-call restrictions (e.g. MCP args). Never loosens anything."""
    new_budget = constraints.budget
    if budget is not None and budget > 0:
        new_budget = budget if new_budget is None else min(new_budget, budget)
    return Constraints(
        diet=stricter_diet(constraints.diet, diet),
        allergens=constraints.allergens | frozenset(normalize_allergens(allergens)),
        budget=new_budget,
        default_budget=constraints.default_budget,
    )


def diet_allows(diet: str, dish: Dish) -> bool:
    if diet == "jain":
        return dish.veg_type == "veg" and dish.jain_friendly
    if diet == "veg":
        return dish.veg_type == "veg"
    if diet == "eggetarian":
        return dish.veg_type in ("veg", "egg")
    return True  # nonveg allows everything


def dish_violations(dish: Dish, constraints: Constraints) -> list[dict]:
    """Every reason this dish is unsafe for the user. An empty list means it's eligible."""
    violations: list[dict] = []
    if not diet_allows(constraints.diet, dish):
        violations.append({
            "code": "DIET_VIOLATION",
            "message": f"{dish.name} is {dish.veg_type}"
            + (" and not Jain-friendly" if constraints.diet == "jain" and not dish.jain_friendly else "")
            + f"; your diet is {DIET_LABELS.get(constraints.diet, constraints.diet)}.",
        })
    conflict = sorted(set(normalize_allergens(dish.allergens)) & constraints.allergens)
    if conflict:
        violations.append({
            "code": "ALLERGEN_CONFLICT",
            "message": f"{dish.name} contains {', '.join(conflict)}, which you must avoid.",
            "allergens": conflict,
        })
    return violations


def is_eligible(dish: Dish, constraints: Constraints) -> bool:
    return not dish_violations(dish, constraints)


ALLERGEN_DISCLAIMER = (
    "Allergen checks use the allergens listed in Twiggy's menu data. They can't rule out "
    "cross-contamination in a real kitchen."
)
