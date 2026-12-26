"""Coupons, free delivery and Twiggy One membership.

Rules that keep pricing safe and predictable:
- Offers only ever LOWER a total, and only when the user opted in (applied a coupon or joined One).
  A user with neither pays exactly subtotal + the documented delivery fee, as before.
- Every total is recomputed here from the server-side cart, so the UI, Genie and MCP agree.
- Applying/removing a coupon or changing membership bumps the cart version and voids open previews,
  so place_order can never use a total the user did not see (the confirmation binds the total).
"""
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, object_session

from app.config import get_settings
from app.models import CANCELLED, Cart, Order, User
from app.models.common import utcnow
from app.services.errors import TwiggyError


@dataclass(frozen=True)
class Coupon:
    code: str
    title: str
    description: str
    kind: str                 # "percent" | "flat" | "free_delivery"
    value: int = 0            # percent or rupees
    max_discount: int | None = None
    min_order: int = 0        # on item subtotal
    members_only: bool = False
    first_order_only: bool = False


COUPONS: tuple[Coupon, ...] = (
    Coupon("WELCOME50", "50% off up to ₹100", "On your first order above ₹149", "percent", 50, 100, 149,
           first_order_only=True),
    Coupon("TWIGGY75", "Flat ₹75 off", "On orders above ₹399", "flat", 75, None, 399),
    Coupon("FREEDEL", "Free delivery", "On orders above ₹199", "free_delivery", 0, None, 199),
    Coupon("PARTY150", "Flat ₹150 off", "On orders above ₹999", "flat", 150, None, 999),
    Coupon("ONE20", "Extra 20% off up to ₹120", "Twiggy One members, orders above ₹249", "percent", 20, 120, 249,
           members_only=True),
)
BY_CODE = {c.code: c for c in COUPONS}

PLANS = {
    "monthly": {"plan": "monthly", "label": "1 month", "price": 99, "days": 30},
    "quarterly": {"plan": "quarterly", "label": "3 months", "price": 249, "days": 90, "best_value": True},
}


# ---------- membership ----------

def is_member(user: User) -> bool:
    return bool(user.membership_expires_at and user.membership_expires_at > utcnow())


def membership_view(user: User, db: Session | None = None) -> dict:
    settings = get_settings()
    view = {
        "active": is_member(user),
        "plan": user.membership_plan if is_member(user) else None,
        "expires_at": user.membership_expires_at.isoformat() if is_member(user) else None,
        "plans": list(PLANS.values()),
        "benefits": [
            f"Free delivery on every order above ₹{settings.member_free_delivery_threshold}",
            "Extra 20% off up to ₹120 with code ONE20",
            "Member badge and priority support (demo)",
        ],
        "free_delivery_threshold": settings.member_free_delivery_threshold,
    }
    if db is not None:
        orders = db.scalars(select(Order).where(Order.user_id == user.id, Order.status != CANCELLED)).all()
        view["total_savings"] = sum(o.discount_amount + max(0, settings.delivery_fee - o.delivery_fee) for o in orders if o.subtotal)
    return view


def join(db: Session, user: User, plan: str) -> dict:
    if plan not in PLANS:
        raise TwiggyError("MEMBERSHIP_PLAN_INVALID", f"Plan must be one of {sorted(PLANS)}.")
    start = user.membership_expires_at if is_member(user) else utcnow()
    user.membership_plan = plan
    user.membership_expires_at = start + timedelta(days=PLANS[plan]["days"])
    _prices_changed(db, user)
    db.commit()
    return membership_view(user, db)


def cancel(db: Session, user: User) -> dict:
    user.membership_plan, user.membership_expires_at = None, None
    _prices_changed(db, user)
    db.commit()
    return membership_view(user, db)


# ---------- coupons ----------

def _has_orders(db: Session | None, user: User) -> bool:
    if db is None:
        return True  # unknown -> treat as not-first (never over-discount)
    return bool(db.scalar(select(func.count()).select_from(Order).where(Order.user_id == user.id, Order.status != CANCELLED)))


def _check(coupon: Coupon, user: User, subtotal: int, db: Session | None) -> str | None:
    """Return why the coupon can't be used now, or None if it can."""
    if coupon.members_only and not is_member(user):
        return "Only for Twiggy One members."
    if coupon.first_order_only and _has_orders(db, user):
        return "Only on your first order."
    if subtotal < coupon.min_order:
        return f"Add items worth ₹{coupon.min_order - subtotal} more to use this."
    return None


def _discount(coupon: Coupon, subtotal: int) -> int:
    if coupon.kind == "percent":
        amount = subtotal * coupon.value // 100
        return min(amount, coupon.max_discount) if coupon.max_discount else amount
    if coupon.kind == "flat":
        return min(coupon.value, subtotal)
    return 0


def price(user: User, cart: Cart, subtotal: int) -> dict:
    """Delivery fee, discount and total for this cart. The only place prices are decided."""
    settings = get_settings()
    db = object_session(cart)
    has_items = bool(cart.items)
    base_fee = settings.delivery_fee if has_items else 0
    member = is_member(user)

    fee, fee_reason = base_fee, None
    if has_items and member and subtotal >= settings.member_free_delivery_threshold:
        fee, fee_reason = 0, "Twiggy One"
    elif has_items and settings.free_delivery_threshold is not None and subtotal >= settings.free_delivery_threshold:
        fee, fee_reason = 0, f"Orders above ₹{settings.free_delivery_threshold}"

    discount, coupon_info = 0, None
    coupon = BY_CODE.get((cart.coupon_code or "").upper())
    if coupon and has_items:
        problem = _check(coupon, user, subtotal, db)
        if problem is None and coupon.kind == "free_delivery":
            if fee == 0:
                problem = "Delivery is already free on this order."
            else:
                fee, fee_reason = 0, coupon.code
        if problem is None:
            discount = _discount(coupon, subtotal)
        saved = discount + (base_fee if coupon.kind == "free_delivery" and problem is None else 0)
        coupon_info = {"code": coupon.code, "title": coupon.title, "applied": problem is None,
                       "savings": saved, "message": problem or f"You saved ₹{saved} with {coupon.code}"}

    tip = (cart.tip_amount or 0) if has_items else 0  # opt-in, goes entirely to the delivery partner
    total = max(0, subtotal + fee - discount) + tip
    gap = None
    if has_items and member and subtotal < settings.member_free_delivery_threshold:
        gap = settings.member_free_delivery_threshold - subtotal
    return {
        "delivery_fee": fee,
        "delivery_fee_original": base_fee,
        "delivery_fee_waived_by": fee_reason,
        "discount": discount,
        "coupon": coupon_info,
        "coupon_code": coupon.code if coupon_info and coupon_info["applied"] else None,
        "total_savings": discount + (base_fee - fee),
        "tip_amount": tip,
        "total_amount": total,
        "is_member": member,
        "free_delivery_gap": gap,
    }


def list_offers(db: Session, user: User, cart: Cart, subtotal: int) -> dict:
    offers = []
    for c in COUPONS:
        problem = _check(c, user, subtotal, db) if cart.items else "Add items to your cart first."
        saving = _discount(c, subtotal) if c.kind != "free_delivery" else get_settings().delivery_fee
        offers.append({"code": c.code, "title": c.title, "description": c.description, "kind": c.kind,
                       "min_order": c.min_order, "members_only": c.members_only, "first_order_only": c.first_order_only,
                       "eligible": problem is None, "reason": problem, "estimated_savings": saving if problem is None else 0})
    offers.sort(key=lambda o: (not o["eligible"], -o["estimated_savings"]))
    return {"offers": offers, "applied_code": cart.coupon_code, "is_member": is_member(user)}


def apply_coupon(db: Session, user: User, cart: Cart, code: str, subtotal: int) -> None:
    coupon = BY_CODE.get(code.strip().upper())
    if coupon is None:
        raise TwiggyError("COUPON_INVALID", f"{code.strip().upper()} isn't a valid coupon.")
    if not cart.items:
        raise TwiggyError("COUPON_NOT_APPLICABLE", "Add items to your cart before applying a coupon.")
    problem = _check(coupon, user, subtotal, db)
    if problem:
        raise TwiggyError("COUPON_NOT_APPLICABLE", f"{coupon.code}: {problem}")
    cart.coupon_code = coupon.code
    _prices_changed(db, user, cart)


def remove_coupon(db: Session, user: User, cart: Cart) -> None:
    cart.coupon_code = None
    _prices_changed(db, user, cart)


def _prices_changed(db: Session, user: User, cart: Cart | None = None) -> None:
    """Totals may have changed: bump the cart version and void open previews."""
    from app.services import cart_service  # local import: cart_service imports this module

    cart = cart or db.scalar(select(Cart).where(Cart.user_id == user.id, Cart.is_active.is_(True)).with_for_update())
    if cart is not None:
        cart.version += 1
    cart_service.invalidate_confirmations(db, user.id)
