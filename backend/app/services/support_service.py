"""Help & support tickets with instant, rule-based replies (demo: there is no human support team)."""
import re
import uuid
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Order, SupportTicket, User
from app.services import simulator_service
from app.services.errors import TwiggyError

CATEGORIES = {
    "late_delivery": "Order is late",
    "missing_item": "Item missing",
    "wrong_item": "Wrong item delivered",
    "quality": "Food quality issue",
    "allergy": "Allergy or diet concern",
    "cancel": "Cancel my order",
    "payment": "Payment or refund",
    "account": "Account or address",
    "other": "Something else",
}


KEYWORDS = [
    ("cancel", ("cancel",)),
    ("late_delivery", ("late", "where is", "where's", "delay", "taking long", "not arrived", "not delivered", "kab", "kahan")),
    ("missing_item", ("missing", "not received", "didn't get", "didnt get", "forgot")),
    ("wrong_item", ("wrong", "different", "incorrect")),
    ("quality", ("cold", "stale", "bad", "quality", "taste", "spoiled", "hair", "burnt", "undercooked")),
    ("allergy", ("allerg", "reaction", "contains", "veg", "non-veg", "egg")),
    ("payment", ("refund", "payment", "charged", "money", "paid")),
    ("account", ("account", "address", "phone", "password", "profile")),
]


SMALL_TALK = re.compile(r"^\s*(ok(ay)?|done|thanks?( you)?|thank u|ty|great|cool|fine|got it|bye|no thanks|nothing|that'?s all|"
                        r"theek hai|thik hai|shukriya|dhanyavad)[\s.!]*$", re.I)
AUTO_CLOSE_AFTER = timedelta(hours=24)


def is_small_talk(message: str) -> bool:
    return bool(SMALL_TALK.match(message or ""))


def infer_category(message: str) -> str:
    """Pick a category from free text, so customers don't have to choose one first."""
    text = message.lower()
    return next((cat for cat, words in KEYWORDS if any(w in text for w in words)), "other")


def _reply(category: str, order: Order | None, items: list[str] | None = None) -> tuple[str, str]:
    """(status, reply). Honest about being a demo: no money moves and no person reads this."""
    if order is not None:
        simulator_service.refresh_status(order)
    status = order.status if order is not None else None
    if category == "late_delivery":
        if status in ("PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"):
            return "resolved", (f"Sorry for the wait. Your order is {status.replace('_', ' ').lower()} and about "
                                f"{simulator_service.remaining_minutes(order)} min away. You can watch it live on the order page.")
        return "resolved", "This order is already delivered or cancelled. If something went wrong with it, tell us under 'Item missing' or 'Food quality'."
    if category == "cancel":
        if order is not None and order.status in simulator_service.CANCELLABLE:
            return "resolved", "You can cancel this order yourself: open the order and tap 'Cancel order'. It's free until the rider picks it up."
        return "resolved", "Orders can be cancelled until the rider picks them up. This one can no longer be cancelled."
    if category in ("missing_item", "wrong_item", "quality"):
        amount = f" of ₹{order.total_amount}" if order is not None else ""
        if order is not None and items:
            picked = [i for i in order.items if i.dish_id in items]
            if picked:
                total = sum(i.unit_price * i.quantity for i in picked)
                names = ", ".join(f"{i.quantity} × {i.dish_name}" for i in picked)
                amount = f" of ₹{total} for {names}"
        return "resolved", (f"We're sorry about that. In a live app we'd refund{amount} to your original payment method. "
                            "This is a demo, so no money was charged and nothing needs refunding.")
    if category == "allergy":
        return "open", ("Your safety matters most. Twiggy blocks dishes that list your allergens, but restaurants can't rule out "
                        "kitchen cross-contamination. If you feel unwell, please seek medical help right away. You can update "
                        "allergies anytime in Profile.")
    if category == "payment":
        return "resolved", "Twiggy is a demo: orders are pay-on-delivery and no payment is ever taken, so there's nothing to refund."
    if category == "account":
        return "resolved", "You can change your name, addresses, phone number, diet and allergies in Profile. Saved addresses are in Profile and the 'Deliver to' menu."
    return "open", "Thanks for writing to us. This is a demo, so tickets are logged but not read by a support team."


def create(db: Session, user: User, category: str, message: str, order_id: str | None, items: list[str] | None = None) -> dict:
    if is_small_talk(message):
        # "ok", "thanks", "done" close the conversation instead of opening a new request.
        _close_open(db, user, order_id)
        return {"id": None, "category": "small_talk", "category_label": "", "message": message, "status": "resolved",
                "reply": "Glad we could help! This chat is now closed. Start a new one anytime.", "created_at": None,
                "order_id": order_id, "restaurant_name": None, "small_talk": True}
    if category == "auto":
        category = infer_category(message)
    if category not in CATEGORIES:
        raise TwiggyError("VALIDATION_ERROR", f"category must be one of {sorted(CATEGORIES)}.")
    order = None
    if order_id:
        try:
            order = db.get(Order, uuid.UUID(order_id))
        except ValueError:
            order = None
        if order is None or order.user_id != user.id:
            raise TwiggyError("ORDER_NOT_FOUND", "No matching order for this user.")
    status, reply = _reply(category, order, items)
    ticket = SupportTicket(user_id=user.id, order_id=order.id if order else None, category=category,
                           message=message.strip()[:1000], status=status, reply=reply)
    db.add(ticket)
    db.commit()
    return view(ticket, order)


def view(t: SupportTicket, order: Order | None = None) -> dict:
    return {"id": str(t.id), "category": t.category, "category_label": CATEGORIES.get(t.category, t.category),
            "message": t.message, "status": t.status, "reply": t.reply, "created_at": t.created_at.isoformat(),
            "order_id": str(t.order_id) if t.order_id else None,
            "restaurant_name": order.restaurant.name if order is not None and order.restaurant else None}


def _close_open(db: Session, user: User, order_id: str | None) -> None:
    stmt = select(SupportTicket).where(SupportTicket.user_id == user.id, SupportTicket.status == "open")
    if order_id:
        try:
            stmt = stmt.where(SupportTicket.order_id == uuid.UUID(order_id))
        except ValueError:
            return
    for t in db.scalars(stmt):
        t.status = "resolved"
    db.commit()


def set_status(db: Session, user: User, ticket_id: str, status: str) -> dict:
    if status not in ("open", "resolved"):
        raise TwiggyError("VALIDATION_ERROR", "status must be open or resolved.")
    try:
        t = db.get(SupportTicket, uuid.UUID(ticket_id))
    except ValueError:
        t = None
    if t is None or t.user_id != user.id:
        raise TwiggyError("NOT_FOUND", "No such help request.")
    t.status = status
    db.commit()
    return view(t, db.get(Order, t.order_id) if t.order_id else None)


def tickets(db: Session, user: User) -> dict:
    rows = db.scalars(select(SupportTicket).where(SupportTicket.user_id == user.id).order_by(SupportTicket.created_at.desc()).limit(50)).all()
    from app.models.common import utcnow
    stale = [t for t in rows if t.status == "open" and utcnow() - t.created_at > AUTO_CLOSE_AFTER]
    for t in stale:  # open requests close automatically after 24 h without activity
        t.status = "resolved"
    if stale:
        db.commit()
    return {"tickets": [view(t, db.get(Order, t.order_id) if t.order_id else None) for t in rows],
            "categories": [{"value": k, "label": v} for k, v in CATEGORIES.items()]}
