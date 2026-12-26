"""Checkout extras the user opts into: delivery-partner tip and scheduled delivery.
Both are stored on the cart, shown in the preview and bound by its confirmation."""
import hashlib
from datetime import datetime, time, timedelta, timezone

from sqlalchemy.orm import Session

from app.models import Order, User
from app.models.common import utcnow
from app.services import cart_service, offers_service
from app.services.errors import TwiggyError

TIP_OPTIONS = (0, 10, 20, 30, 50, 100)
IST = timezone(timedelta(hours=5, minutes=30))  # all six cities; restaurant hours are local time
MIN_LEAD = timedelta(minutes=45)
MAX_AHEAD = timedelta(days=2)

PARTNERS = ["Ravi Kumar", "Arjun Singh", "Imran Khan", "Suresh Babu", "Manoj Yadav", "Vikram Rao",
            "Anil Das", "Rahul Patil", "Deepak Nair", "Karthik S", "Faizal Ahmed", "Prakash Joshi"]


def set_tip(db: Session, user: User, amount: int) -> dict:
    if amount not in TIP_OPTIONS:
        raise TwiggyError("VALIDATION_ERROR", f"Tip must be one of {list(TIP_OPTIONS)}.")
    cart = cart_service.get_or_create_cart(db, user, lock=True)
    cart.tip_amount = amount
    offers_service._prices_changed(db, user, cart)
    db.commit()
    db.refresh(cart)
    return cart_service.cart_view(db, user, cart)


def set_cooking_note(db: Session, user: User, note: str | None) -> dict:
    """Cooking instructions for the restaurant ("less oil", "no onion"). Part of what the user confirms, so changing
    it voids open previews. It never changes allergens or diet: those are still checked from the dataset."""
    text = " ".join((note or "").split())[:200] or None
    cart = cart_service.get_or_create_cart(db, user, lock=True)
    if text != cart.cooking_note:
        cart.cooking_note = text
        offers_service._prices_changed(db, user, cart)
        db.commit()
        db.refresh(cart)
    return cart_service.cart_view(db, user, cart)


def _open_window(open_hours: str) -> tuple[time, time] | None:
    try:
        start, end = (datetime.strptime(part.strip(), "%H:%M").time() for part in open_hours.split("-"))
        return start, end
    except ValueError:
        return None


def _within_hours(open_hours: str, when_local: datetime) -> bool:
    window = _open_window(open_hours)
    if window is None:
        return True
    start, end, t = window[0], window[1], when_local.time()
    return start <= t <= end if start <= end else (t >= start or t <= end)  # overnight, e.g. 18:00-02:00


def set_schedule(db: Session, user: User, when: datetime | None) -> dict:
    cart = cart_service.get_or_create_cart(db, user, lock=True)
    if when is not None:
        if when.tzinfo is None:
            when = when.replace(tzinfo=IST)
        now = utcnow()
        if not cart.items or cart.restaurant is None:
            raise TwiggyError("EMPTY_CART", "Add items before scheduling a delivery.")
        if when < now + MIN_LEAD:
            raise TwiggyError("VALIDATION_ERROR", "Pick a time at least 45 minutes from now.")
        if when > now + MAX_AHEAD:
            raise TwiggyError("VALIDATION_ERROR", "You can schedule up to 2 days ahead.")
        if not _within_hours(cart.restaurant.open_hours, when.astimezone(IST)):
            raise TwiggyError("RESTAURANT_CLOSED", f"{cart.restaurant.name} delivers only during {cart.restaurant.open_hours}.")
    cart.scheduled_for = when
    offers_service._prices_changed(db, user, cart)  # schedule is part of what the user confirms
    db.commit()
    db.refresh(cart)
    return cart_service.cart_view(db, user, cart)


def delivery_partner(order: Order) -> dict | None:
    """A simulated rider, stable per order (no real person or phone number)."""
    if order.status in ("PLACED", "CANCELLED"):
        return None
    seed = int(hashlib.sha256(str(order.id).encode()).hexdigest(), 16)
    return {
        "name": PARTNERS[seed % len(PARTNERS)],
        "rating": round(4.5 + (seed % 5) / 10, 1),
        "vehicle": "Bike" if seed % 3 else "Scooter",
        "deliveries": 300 + seed % 2700,
        "simulated": True,
    }
