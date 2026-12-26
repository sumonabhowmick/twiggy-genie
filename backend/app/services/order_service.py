"""Order preview, placement, tracking and cancellation."""
import uuid

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.models import CANCELLED, ORDER_STAGES, Order, OrderConfirmation, OrderEvent, OrderItem, User
from app.models.common import utcnow
from app.services import cart_service, checkout_service, delivery_service, confirmation_service, group_service, guardrail_service, simulator_service
from app.services.errors import TwiggyError
from app.services.serializers import restaurant_summary


def _revalidate_cart(user, cart) -> None:
    """Shared by preview and place. Raises on the first safety problem."""
    if not cart.items:
        raise TwiggyError("EMPTY_CART", "Your cart is empty. Add a dish first.")
    if cart.restaurant is None or not cart.restaurant.is_open:
        name = cart.restaurant.name if cart.restaurant else "This restaurant"
        raise TwiggyError("RESTAURANT_CLOSED", f"{name} is closed and not taking orders.")
    far = delivery_service.out_of_area_message(cart.restaurant, user)
    if far:  # e.g. the cart was filled in Bengaluru and the user then moved to Pune
        raise TwiggyError("OUT_OF_DELIVERY_AREA", far, {"restaurant_city": cart.restaurant.city, "user_city": user.city})
    constraints = guardrail_service.effective_constraints(user, cart)
    for item in cart.items:
        violations = guardrail_service.dish_violations(item.dish, constraints)
        if violations:
            raise TwiggyError(violations[0]["code"], " ".join(v["message"] for v in violations),
                              {"dish_id": item.dish_id, "violations": violations})
    totals = cart_service.cart_totals(user, cart)
    if constraints.budget is not None and totals["total_amount"] > constraints.budget:
        raise TwiggyError("BUDGET_EXCEEDED",
                          f"Cart total ₹{totals['total_amount']} is above the ₹{constraints.budget} limit for this order.",
                          {"cart_total": totals["total_amount"], "budget": constraints.budget})


def _require_address(user: User) -> None:
    if len((user.address or "").strip()) < 3:
        raise TwiggyError("ADDRESS_REQUIRED",
                          "Add a delivery address to your profile before ordering. Nothing was ordered.")


def preview_order(db: Session, user: User) -> dict:
    settings = get_settings()
    _require_address(user)
    try:
        cart = cart_service.get_or_create_cart(db, user, lock=True)
        _revalidate_cart(user, cart)
        totals = cart_service.cart_totals(user, cart)
        confirmation = confirmation_service.issue(db, user, cart, totals["total_amount"])
        db.commit()
    except Exception:
        db.rollback()
        raise

    view = cart_service.cart_view(db, user, cart)
    required_flags = []
    if confirmation.requires_high_value_confirmation:
        required_flags.append("high_value_acknowledged")
    if confirmation.exceeds_default_budget:
        required_flags.append("budget_acknowledged")
    instruction = (
        "Show this summary to the user and get their explicit approval before calling place_order "
        "with this confirmation_id. Do not approve on the user's behalf."
    )
    if confirmation.requires_high_value_confirmation:
        instruction += (f" The total is above ₹{settings.high_value_order_threshold}: get a SECOND explicit "
                        "confirmation of the amount, then pass high_value_acknowledged=true.")
    if confirmation.exceeds_default_budget:
        instruction += (f" The total exceeds the user's default budget of ₹{user.default_budget}: ask the user "
                        "and, if they agree, pass budget_acknowledged=true.")
    return {
        "confirmation_id": confirmation.id,
        "expires_at": confirmation.expires_at.isoformat(),
        "expires_in_seconds": settings.confirmation_ttl_seconds,
        "restaurant": view["restaurant"],
        "items": view["items"],
        "subtotal": view["subtotal"],
        "delivery_fee": view["delivery_fee"],
        "total_amount": view["total_amount"],
        "delivery_fee_original": view["delivery_fee_original"],
        "discount": view["discount"],
        "coupon_code": view["coupon_code"],
        "total_savings": view["total_savings"],
        "tip_amount": view["tip_amount"],
        "scheduled_for": cart.scheduled_for.isoformat() if cart.scheduled_for else None,
        "cooking_note": cart.cooking_note,
        "eta_minutes": view["eta_minutes"],
        "delivery_address": user.address,
        "contact_phone": user.phone,
        "delivery_pincode": user.pincode,
        "requires_high_value_confirmation": confirmation.requires_high_value_confirmation,
        "exceeds_default_budget": confirmation.exceeds_default_budget,
        "required_acknowledgements": required_flags,
        "budget_warnings": view["budget_warnings"],
        "instruction": instruction,
    }


def place_order(
    db: Session,
    user: User,
    confirmation_id: str | None,
    *,
    high_value_acknowledged: bool = False,
    budget_acknowledged: bool = False,
) -> dict:
    """Place the order for the CURRENT server-side cart, if and only if the confirmation is valid.

    Runs in one transaction: lock confirmation, lock cart, verify, create order,
    consume confirmation (conditional UPDATE), clear cart. Concurrent duplicates
    fail on the row lock or on the unique orders.confirmation_id.
    """
    if not confirmation_id:
        raise TwiggyError("CONFIRMATION_REQUIRED", "Call preview_order first and pass its confirmation_id.")
    _require_address(user)
    now = utcnow()
    try:
        confirmation = db.scalar(
            select(OrderConfirmation)
            .where(OrderConfirmation.id == confirmation_id.strip(), OrderConfirmation.user_id == user.id)
            .with_for_update()
        )
        # Another user's id looks exactly like a non-existent one (no information leak).
        if confirmation is None:
            raise TwiggyError("CONFIRMATION_INVALID", "Unknown confirmation_id. Call preview_order to get a new one.")
        if confirmation.consumed_at is not None:
            raise TwiggyError("CONFIRMATION_ALREADY_USED", "This confirmation was already used to place an order.")
        if confirmation.invalidated_at is not None:
            raise TwiggyError("CART_CHANGED", "The cart or profile changed after this preview. Call preview_order again.")
        if confirmation.expires_at <= now:
            raise TwiggyError("CONFIRMATION_EXPIRED", "This confirmation expired. Call preview_order again.")

        cart = cart_service.get_or_create_cart(db, user, lock=True)
        if (cart.id != confirmation.cart_id or cart.version != confirmation.cart_version
                or confirmation_service.cart_hash(cart) != confirmation.cart_hash):
            raise TwiggyError("CART_CHANGED", "The cart changed after this preview. Call preview_order again.")
        if confirmation_service.profile_hash(user) != confirmation.profile_hash:
            raise TwiggyError("PROFILE_CHANGED", "Your profile changed after this preview. Call preview_order again.")
        _revalidate_cart(user, cart)
        totals = cart_service.cart_totals(user, cart)
        if totals["total_amount"] != confirmation.total_amount:
            raise TwiggyError("CART_CHANGED", "The total changed after this preview. Call preview_order again.")
        if confirmation.requires_high_value_confirmation and not high_value_acknowledged:
            raise TwiggyError(
                "HIGH_VALUE_CONFIRMATION_REQUIRED",
                f"Order total ₹{confirmation.total_amount} is above ₹{get_settings().high_value_order_threshold}. "
                "Get a second explicit confirmation from the user, then retry with high_value_acknowledged=true.",
                {"total_amount": confirmation.total_amount},
            )
        if confirmation.exceeds_default_budget and not budget_acknowledged:
            raise TwiggyError(
                "BUDGET_CONFIRMATION_REQUIRED",
                f"Order total ₹{confirmation.total_amount} exceeds the default budget of ₹{user.default_budget}. "
                "Ask the user; if they agree, retry with budget_acknowledged=true.",
                {"total_amount": confirmation.total_amount, "default_budget": user.default_budget},
            )

        # Atomically consume: exactly one request can flip consumed_at from NULL.
        consumed = db.execute(
            update(OrderConfirmation)
            .where(OrderConfirmation.id == confirmation.id, OrderConfirmation.consumed_at.is_(None))
            .values(consumed_at=now)
        )
        if consumed.rowcount != 1:
            raise TwiggyError("CONFIRMATION_ALREADY_USED", "This confirmation was already used to place an order.")

        order = Order(
            id=uuid.uuid4(),
            user_id=user.id,
            restaurant_id=cart.restaurant_id,
            confirmation_id=confirmation.id,
            status="PLACED",
            subtotal=totals["subtotal"],
            delivery_fee=totals["delivery_fee"],
            total_amount=totals["total_amount"],
            discount_amount=totals["discount"],
            coupon_code=totals["coupon_code"],
            tip_amount=totals["tip_amount"],
            scheduled_for=cart.scheduled_for,
            cooking_note=cart.cooking_note,
            estimated_delivery_minutes=totals["eta_minutes"],
            delivery_address=user.address,  # always the authenticated profile's address
            contact_phone=user.phone,
            delivery_pincode=user.pincode,
            delivery_latitude=user.latitude,
            delivery_longitude=user.longitude,
            placed_at=now,
        )
        order.items = [
            OrderItem(
                dish_id=item.dish_id, dish_name=item.dish.name, quantity=item.quantity, unit_price=item.dish.price,
                allergens_snapshot=list(item.dish.allergens or []), veg_type_snapshot=item.dish.veg_type,
                spice_level_snapshot=item.dish.spice_level,
            )
            for item in cart.items
        ]
        order.events = [OrderEvent(status="PLACED", at=now)]
        db.add(order)
        cart_service._reset_cart(cart, db)
        cart.request_budget, cart.request_allergens, cart.request_diet = None, [], None
        cart.coupon_code, cart.tip_amount, cart.scheduled_for, cart.cooking_note = None, 0, None, None
        cart.version += 1
        group_service.mark_ordered(db, user)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise TwiggyError("CONFIRMATION_ALREADY_USED", "This confirmation was already used to place an order.")
    except Exception:
        db.rollback()
        raise

    db.refresh(order)
    return {"placed": True, **order_view(order)}


def _load_order(db: Session, user: User, order_id: str | None) -> Order:
    stmt = select(Order).where(Order.user_id == user.id).options(
        selectinload(Order.items), selectinload(Order.events), selectinload(Order.restaurant)
    )
    if order_id:
        try:
            stmt = stmt.where(Order.id == uuid.UUID(str(order_id).strip()))
        except ValueError:
            raise TwiggyError("ORDER_NOT_FOUND", f"No order {order_id!r} for this user.")
    else:
        stmt = stmt.order_by(Order.placed_at.desc()).limit(1)
    order = db.scalar(stmt)
    if order is None:
        raise TwiggyError("ORDER_NOT_FOUND", "No matching order for this user." if order_id else "You have no orders yet.")
    return order


_STAGE_RANK = {stage: i for i, stage in enumerate((*ORDER_STAGES, CANCELLED))}


def _tracking(order: Order) -> dict | None:
    """Everything the client needs to animate the (simulated) rider between restaurant and home.
    Times are server timestamps; `server_time` lets the client correct for clock skew."""
    if order.status == CANCELLED or order.restaurant is None:
        return None
    settings = get_settings()
    return {
        "restaurant": {"lat": order.restaurant.lat, "lng": order.restaurant.lng, "name": order.restaurant.name},
        "home": {"lat": order.delivery_latitude, "lng": order.delivery_longitude},
        "kitchen_start_at": simulator_service.start_time(order).isoformat(),
        "picked_up_at": simulator_service.stage_time(order, "OUT_FOR_DELIVERY").isoformat(),
        "delivered_at": simulator_service.stage_time(order, "DELIVERED").isoformat(),
        "server_time": utcnow().isoformat(),
        "simulation_speed": settings.order_simulation_speed,
        "simulated": True,
    }


def order_view(order: Order) -> dict:
    return {
        "order_id": str(order.id),
        "status": order.status,
        "restaurant": restaurant_summary(order.restaurant) if order.restaurant else {"restaurant_id": order.restaurant_id},
        "items": [{"dish_id": i.dish_id, "name": i.dish_name, "quantity": i.quantity, "unit_price": i.unit_price}
                  for i in order.items],
        "subtotal": order.subtotal,
        "delivery_fee": order.delivery_fee,
        "total_amount": order.total_amount,
        "delivery_fee_original": get_settings().delivery_fee if order.subtotal else 0,
        "discount_amount": order.discount_amount or 0,
        "coupon_code": order.coupon_code,
        "tip_amount": order.tip_amount or 0,
        "scheduled_for": order.scheduled_for.isoformat() if order.scheduled_for else None,
        "cooking_note": order.cooking_note,
        "delivery_partner": checkout_service.delivery_partner(order),
        "tracking": _tracking(order),
        "rating": ({"food_rating": order.rating.food_rating, "partner_rating": order.rating.partner_rating,
                    "partner_tags": list(order.rating.partner_tags or []), "review": order.rating.review}
                   if order.rating is not None else None),
        "estimated_delivery_minutes": order.estimated_delivery_minutes,
        "remaining_minutes": simulator_service.remaining_minutes(order),
        "delivery_address": order.delivery_address,
        "contact_phone": order.contact_phone,
        "delivery_pincode": order.delivery_pincode,
        "placed_at": order.placed_at.isoformat(),
        "cancellable": order.status in simulator_service.CANCELLABLE,
        "timeline": [{"status": e.status, "at": e.at.isoformat()}
                     for e in sorted(order.events, key=lambda e: _STAGE_RANK.get(e.status, 99))],
        "simulated": True,
    }


def track_order(db: Session, user: User, order_id: str | None = None) -> dict:
    order = _load_order(db, user, order_id)
    if simulator_service.refresh_status(order):
        db.commit()
    return order_view(order)


def cancel_order(db: Session, user: User, order_id: str | None, reason: str | None = None) -> dict:
    order = _load_order(db, user, order_id)
    db.refresh(order, with_for_update=True)
    simulator_service.refresh_status(order)
    if order.status not in simulator_service.CANCELLABLE:
        db.commit()
        raise TwiggyError(
            "CANCELLATION_NOT_ALLOWED",
            f"Order is {order.status}; orders can only be cancelled before they are out for delivery.",
            {"status": order.status},
        )
    now = utcnow()
    order.status = CANCELLED
    order.cancelled_at = now
    order.cancel_reason = (reason or "")[:300] or None
    order.events.append(OrderEvent(status=CANCELLED, at=now))
    db.commit()
    return {"cancelled": True, **order_view(order)}


def list_orders(db: Session, user: User, limit: int = 20) -> list[dict]:
    orders = db.scalars(
        select(Order).where(Order.user_id == user.id).order_by(Order.placed_at.desc()).limit(min(limit, 100))
        .options(selectinload(Order.items), selectinload(Order.events), selectinload(Order.restaurant))
    ).all()
    changed = [simulator_service.refresh_status(o) for o in orders]
    if any(changed):
        db.commit()
    return [order_view(o) for o in orders]
