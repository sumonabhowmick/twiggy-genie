"""Preference memory from REAL order history (no vector DB, no invented history).

Primary source: DELIVERED orders. Favourites are re-validated against the
current profile, allergens and restaurant availability before being suggested.
"""
from collections import Counter

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Dish, Order, User
from app.services import guardrail_service, simulator_service


def preferences(db: Session, user: User) -> dict:
    orders = db.scalars(
        select(Order).where(Order.user_id == user.id).options(selectinload(Order.items), selectinload(Order.restaurant),
                                                              selectinload(Order.events))
    ).all()
    for order in orders:
        simulator_service.refresh_status(order)
    db.commit()
    delivered = [o for o in orders if o.status == "DELIVERED"]
    if not delivered:
        return {"has_history": False, "delivered_orders": 0}

    dish_counts: Counter[str] = Counter()
    restaurant_counts: Counter[str] = Counter()
    cuisine_counts: Counter[str] = Counter()
    spice_levels: list[int] = []
    for order in delivered:
        restaurant_counts[order.restaurant_id] += 1
        cuisine_counts[order.restaurant.cuisine] += 1
        for item in order.items:
            dish_counts[item.dish_id] += item.quantity
            spice_levels.append(item.spice_level_snapshot)

    constraints = guardrail_service.effective_constraints(user)
    usual = []
    for dish_id, count in dish_counts.most_common(5):
        dish = db.get(Dish, dish_id)
        if dish and dish.restaurant.is_open and guardrail_service.is_eligible(dish, constraints):
            usual.append({"dish_id": dish.id, "name": dish.name, "restaurant_id": dish.restaurant_id,
                          "restaurant_name": dish.restaurant.name, "price": dish.price, "times_ordered": count})
    totals = [o.total_amount for o in delivered]
    return {
        "has_history": True,
        "delivered_orders": len(delivered),
        "usual_dishes": usual[:3],  # only currently-safe, currently-orderable favourites
        "favourite_restaurant_ids": [r for r, _ in restaurant_counts.most_common(3)],
        "favourite_cuisine": cuisine_counts.most_common(1)[0][0],
        "typical_spend": {"min": min(totals), "max": max(totals), "avg": round(sum(totals) / len(totals))},
        "preferred_spice_level": round(sum(spice_levels) / len(spice_levels)) if spice_levels else None,
    }
