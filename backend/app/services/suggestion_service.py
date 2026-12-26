"""Suggestions from time of day and live weather, limited to dishes this user can actually order."""
import re
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import Dish, Restaurant, User
from app.services import delivery_service, guardrail_service, weather_service

MOODS = {
    "rainy": ("Rainy day comfort", "It's raining in {city}. Something hot and comforting?",
              ["Pav Bhaji", "Masala Dosa", "Medu Vada", "Idli Sambar", "Chole Bhature", "Dal Makhani", "Aloo Paratha",
               "Butter Chicken", "Rogan Josh", "Millet Khichdi", "Vada Pav"]),
    "cold": ("Warm up", "It's a cool {temp}°C in {city}. Warm, hearty food sounds right.",
             ["Dal Makhani", "Butter Chicken", "Rogan Josh", "Paneer Butter Masala", "Chole Bhature", "Aloo Paratha",
              "Mutton Biryani", "Hyderabadi Chicken Biryani", "Millet Khichdi", "Gulab Jamun"]),
    "hot": ("Beat the heat", "It's {temp}°C in {city}. Keep it light and cool.",
            ["Fruit Custard", "Rasmalai", "Quinoa Salad", "Sprouts Chaat", "Bhel Puri", "Paneer Tikka Salad",
             "Lemon Rice", "Grilled Chicken Bowl", "Pani Puri"]),
    "breakfast": ("Breakfast picks", "Good morning! Start the day with a classic.",
                  ["Idli Sambar", "Masala Dosa", "Mysore Masala Dosa", "Rava Upma", "Aloo Paratha", "Medu Vada"]),
    "lunch": ("Lunch picks", "Lunchtime. Something filling?",
              ["Veg Thali", "Veg Dum Biryani", "Hyderabadi Chicken Biryani", "Dal Makhani", "Kadai Paneer", "Lemon Rice"]),
    "evening snack": ("Evening snacks", "Chai-time cravings? Try a street-food favourite.",
                      ["Pani Puri", "Vada Pav", "Bhel Puri", "Dabeli", "Pav Bhaji", "Chilli Paneer", "Veg Manchurian"]),
    "dinner": ("Dinner picks", "Dinner time. Here's what's good tonight.",
               ["Butter Chicken", "Paneer Butter Masala", "Veg Dum Biryani", "Mutton Biryani", "Kadai Paneer",
                "Veg Hakka Noodles", "Rogan Josh"]),
    "late-night snack": ("Late-night bites", "Up late? Quick comfort food it is.",
                         ["Egg Fried Rice", "Veg Hakka Noodles", "Schezwan Fried Rice", "Chocolate Brownie", "Chicken Kathi Roll"]),
}


def _meal(hour: int) -> str:
    return ("late-night snack" if hour < 5 else "breakfast" if hour < 11 else "lunch" if hour < 16
            else "evening snack" if hour < 19 else "dinner" if hour < 23 else "late-night snack")


def suggestions(db: Session, user: User) -> dict:
    now = datetime.now(ZoneInfo("Asia/Kolkata"))
    meal = _meal(now.hour)
    weather = weather_service.current(user.city)
    mood = meal
    if weather:
        if weather["rainy"]:
            mood = "rainy"
        elif weather["temp_c"] >= 32:
            mood = "hot"
        elif weather["temp_c"] <= 18 and meal in ("lunch", "dinner", "late-night snack"):
            mood = "cold"
    title, line, wanted = MOODS[mood]
    headline = line.format(city=user.city, temp=weather["temp_c"] if weather else "")

    constraints = guardrail_service.effective_constraints(user, None)
    dishes = db.scalars(select(Dish).join(Restaurant).options(joinedload(Dish.restaurant))
                        .where(Restaurant.city == user.city, Restaurant.is_open.is_(True))).all()
    base = lambda name: re.sub(r"\s*\(.*?\)\s*", "", name).strip()  # noqa: E731
    picks, seen = [], set()
    for d in sorted(dishes, key=lambda d: (wanted.index(base(d.name)) if base(d.name) in wanted else 99, -d.rating)):
        if base(d.name) not in wanted or base(d.name) in seen or guardrail_service.dish_violations(d, constraints):
            continue
        seen.add(base(d.name))
        picks.append({"dish_id": d.id, "name": d.name, "price": d.price, "rating": d.rating, "veg_type": d.veg_type,
                      "restaurant_id": d.restaurant_id, "restaurant_name": d.restaurant.name,
                      "eta_minutes": delivery_service.eta_minutes(d.restaurant, user, d.prep_minutes)})
        if len(picks) == 6:
            break
    # Not enough dishes matching the moment in this city: fill up with the best-rated dishes the user can eat,
    # so the row never looks empty (still safe: same guardrail check).
    if len(picks) < 6:
        for d in sorted(dishes, key=lambda d: -d.rating):
            if base(d.name) in seen or guardrail_service.dish_violations(d, constraints):
                continue
            seen.add(base(d.name))
            picks.append({"dish_id": d.id, "name": d.name, "price": d.price, "rating": d.rating, "veg_type": d.veg_type,
                          "restaurant_id": d.restaurant_id, "restaurant_name": d.restaurant.name,
                          "eta_minutes": delivery_service.eta_minutes(d.restaurant, user, d.prep_minutes)})
            if len(picks) == 6:
                break
    prompts = [f"Something for {meal} under ₹300", "Quick bite in under 30 minutes"]
    if picks:
        prompts.insert(0, f"Get me {base(picks[0]['name'])} from {picks[0]['restaurant_name']}")
    if weather and mood in ("rainy", "cold", "hot"):
        prompts.insert(0, {"rainy": "Something hot for this rain", "cold": "Something warm and spicy",
                           "hot": "Something light and cool for this heat"}[mood])
    return {"meal": meal, "mood": mood, "title": title, "headline": headline, "weather": weather,
            "local_time": now.strftime("%H:%M"), "picks": picks, "prompts": prompts[:4]}
