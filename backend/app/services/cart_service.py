"""Cart management. Every change:

1. locks the user's cart row (SELECT ... FOR UPDATE),
2. re-checks diet, allergens, availability, restaurant consistency and budget,
3. bumps cart.version and invalidates outstanding confirmations,
4. commits atomically (or rolls back on any violation).
"""
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.models import Cart, CartItem, Dish, OrderConfirmation, User
from app.models.common import utcnow
from app.services import delivery_service, guardrail_service, offers_service
from app.services.errors import TwiggyError
from app.services.serializers import restaurant_summary
from app.utils.normalization import normalize_allergens, normalize_diet

OPERATIONS = ("add", "set", "remove")


def get_or_create_cart(db: Session, user: User, *, lock: bool = False) -> Cart:
    stmt = select(Cart).where(Cart.user_id == user.id, Cart.is_active.is_(True)).options(selectinload(Cart.items).selectinload(CartItem.dish))
    if lock:
        stmt = stmt.with_for_update()
    cart = db.scalar(stmt)
    if cart is None:
        # Two first requests can race to create the cart; the partial unique index lets only one win,
        # and the loser simply reads the winner's cart.
        try:
            with db.begin_nested():
                db.add(Cart(user_id=user.id, version=0, request_allergens=[]))
        except IntegrityError:
            pass
        cart = db.scalar(stmt)
    return cart


def invalidate_confirmations(db: Session, user_id, reason_time=None) -> None:
    """Any cart or profile change voids every unused confirmation for this user."""
    db.execute(
        update(OrderConfirmation)
        .where(
            OrderConfirmation.user_id == user_id,
            OrderConfirmation.consumed_at.is_(None),
            OrderConfirmation.invalidated_at.is_(None),
        )
        .values(invalidated_at=reason_time or utcnow())
    )


def _apply_request_constraints(
    cart: Cart, *, max_cart_total: int | None, avoid_allergens: list[str] | None, diet: str | None
) -> None:
    """Persist per-order constraints on the cart. Tighten only, never loosen."""
    if max_cart_total is not None and max_cart_total > 0:
        cart.request_budget = max_cart_total if cart.request_budget is None else min(cart.request_budget, max_cart_total)
    if avoid_allergens:
        cart.request_allergens = sorted(set(cart.request_allergens or []) | set(normalize_allergens(avoid_allergens)))
    if diet and normalize_diet(diet):
        cart.request_diet = guardrail_service.stricter_diet(cart.request_diet, diet)


def _subtotal(cart: Cart) -> int:
    return sum(item.dish.price * item.quantity for item in cart.items)


def _reset_cart(cart: Cart, db: Session) -> None:
    for item in list(cart.items):
        db.delete(item)
    cart.items.clear()
    cart.restaurant_id = None


def update_cart(
    db: Session,
    user: User,
    *,
    dish_id: str,
    quantity: int = 1,
    operation: str = "add",
    replace_dish_id: str | None = None,
    replace_cart: bool = False,
    max_cart_total: int | None = None,
    avoid_allergens: list[str] | None = None,
    diet: str | None = None,
) -> dict:
    """Add, set or remove one dish. `replace_dish_id` swaps an existing item atomically."""
    settings = get_settings()
    operation = (operation or "add").lower()
    if operation not in OPERATIONS:
        raise TwiggyError("VALIDATION_ERROR", f"operation must be one of {OPERATIONS}.")
    if operation != "remove" and not (1 <= quantity <= settings.max_item_quantity) and not (operation == "set" and quantity == 0):
        raise TwiggyError(
            "INVALID_QUANTITY", f"Quantity must be between 1 and {settings.max_item_quantity}.", {"quantity": quantity}
        )

    try:
        cart = get_or_create_cart(db, user, lock=True)
        _apply_request_constraints(cart, max_cart_total=max_cart_total, avoid_allergens=avoid_allergens, diet=diet)
        constraints = guardrail_service.effective_constraints(user, cart)
        dish_id = (dish_id or "").strip().upper()
        items_by_dish = {item.dish_id: item for item in cart.items}

        # Removal or set-to-0 needs no safety checks.
        if operation == "remove" or (operation == "set" and quantity == 0):
            item = items_by_dish.get(dish_id)
            if item is None:
                raise TwiggyError("ITEM_NOT_IN_CART", f"{dish_id} is not in your cart.")
            cart.items.remove(item)
            db.delete(item)
        else:
            dish = db.get(Dish, dish_id)
            if dish is None:
                raise TwiggyError("DISH_NOT_FOUND", f"No dish with id {dish_id!r}.")
            if not dish.restaurant.is_open:
                raise TwiggyError("RESTAURANT_CLOSED", f"{dish.restaurant.name} is closed and not taking orders.")
            far = delivery_service.out_of_area_message(dish.restaurant, user)
            if far:
                raise TwiggyError("OUT_OF_DELIVERY_AREA", far, {"restaurant_city": dish.restaurant.city, "user_city": user.city})
            violations = guardrail_service.dish_violations(dish, constraints)
            if violations:
                raise TwiggyError(violations[0]["code"], " ".join(v["message"] for v in violations),
                                  {"dish_id": dish.id, "violations": violations})

            if replace_dish_id:
                old = items_by_dish.get(replace_dish_id.strip().upper())
                if old is None:
                    raise TwiggyError("ITEM_NOT_IN_CART", f"{replace_dish_id} is not in your cart, so it can't be replaced.")
                cart.items.remove(old)
                db.delete(old)
                items_by_dish.pop(old.dish_id, None)

            if cart.items and cart.restaurant_id and cart.restaurant_id != dish.restaurant_id:
                if not replace_cart:
                    raise TwiggyError(
                        "CART_RESTAURANT_CONFLICT",
                        "Your cart has items from another restaurant. Ask the user whether to clear it, then retry "
                        "with replace_cart=true.",
                        {"cart_restaurant_id": cart.restaurant_id, "dish_restaurant_id": dish.restaurant_id},
                    )
                _reset_cart(cart, db)
                items_by_dish = {}

            item = items_by_dish.get(dish.id)
            new_qty = quantity if operation == "set" or item is None else item.quantity + quantity
            if new_qty > settings.max_item_quantity:
                raise TwiggyError("INVALID_QUANTITY", f"At most {settings.max_item_quantity} of one dish per order.")
            if item is None:
                cart.items.append(CartItem(dish_id=dish.id, dish=dish, quantity=new_qty))
            else:
                item.quantity = new_qty
            cart.restaurant_id = dish.restaurant_id

        if not cart.items:
            cart.restaurant_id = None

        # Explicit request budget is a hard limit on the full total (items + delivery).
        total = cart_totals(user, cart)["total_amount"]
        if constraints.budget is not None and total > constraints.budget:
            raise TwiggyError(
                "BUDGET_EXCEEDED",
                f"That would make the cart total ₹{total}, above the ₹{constraints.budget} limit.",
                {"cart_total": total, "budget": constraints.budget},
            )

        cart.version += 1
        invalidate_confirmations(db, user.id)
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(cart)
    return cart_view(db, user, cart)


def clear_cart(db: Session, user: User, *, reset_constraints: bool = True) -> dict:
    cart = get_or_create_cart(db, user, lock=True)
    _reset_cart(cart, db)
    cart.coupon_code, cart.tip_amount, cart.scheduled_for, cart.cooking_note = None, 0, None, None
    if reset_constraints:
        cart.request_budget, cart.request_allergens, cart.request_diet = None, [], None
    cart.version += 1
    invalidate_confirmations(db, user.id)
    db.commit()
    db.refresh(cart)
    return cart_view(db, user, cart)


def set_constraints(
    db: Session, user: User, *, max_cart_total: int | None = None,
    avoid_allergens: list[str] | None = None, diet: str | None = None,
) -> dict:
    """Record request constraints without changing items (tighten only)."""
    cart = get_or_create_cart(db, user, lock=True)
    _apply_request_constraints(cart, max_cart_total=max_cart_total, avoid_allergens=avoid_allergens, diet=diet)
    cart.version += 1
    invalidate_confirmations(db, user.id)
    db.commit()
    db.refresh(cart)
    return cart_view(db, user, cart)


def cart_totals(user: User, cart: Cart) -> dict:
    """Subtotal, delivery fee, discount and total. Offers (coupon, Twiggy One) can only lower the total."""
    subtotal = _subtotal(cart)
    eta = None
    if cart.items and cart.restaurant is not None:
        eta = delivery_service.eta_minutes(cart.restaurant, user, max(i.dish.prep_minutes for i in cart.items))
    return {"subtotal": subtotal, **offers_service.price(user, cart, subtotal), "eta_minutes": eta}


def cart_view(db: Session, user: User, cart: Cart | None = None) -> dict:
    """Server-computed cart snapshot (the single source of truth for every UI and the agent)."""
    if cart is None:
        cart = get_or_create_cart(db, user)
        db.commit()
    settings = get_settings()
    constraints = guardrail_service.effective_constraints(user, cart)
    totals = cart_totals(user, cart)

    items, problems = [], []
    for item in cart.items:
        violations = guardrail_service.dish_violations(item.dish, constraints)
        problems += [v["message"] for v in violations]
        items.append({
            "dish_id": item.dish_id,
            "name": item.dish.name,
            "quantity": item.quantity,
            "unit_price": item.dish.price,
            "line_total": item.dish.price * item.quantity,
            "veg_type": item.dish.veg_type,
            "spice_level": item.dish.spice_level,
            "allergens": list(item.dish.allergens or []),
        })
    if cart.restaurant is not None and not cart.restaurant.is_open:
        problems.append(f"{cart.restaurant.name} is closed.")
    if cart.restaurant is not None and (far := delivery_service.out_of_area_message(cart.restaurant, user)):
        problems.append(far + " Switch your delivery address or start a new cart.")

    warnings = []
    total = totals["total_amount"]
    if constraints.budget is not None and total > constraints.budget:
        warnings.append(f"Total ₹{total} is above your ₹{constraints.budget} limit for this order.")
    if items and user.budget_set and total > constraints.default_budget:
        warnings.append(f"Total ₹{total} is above your default budget of ₹{constraints.default_budget}.")
    if total > settings.high_value_order_threshold:
        warnings.append(f"High-value order (above ₹{settings.high_value_order_threshold}); extra confirmation required.")

    return {
        "cart_id": str(cart.id),
        "cart_version": cart.version,
        "restaurant": restaurant_summary(cart.restaurant) if cart.restaurant is not None else None,
        "items": items,
        "item_count": sum(i["quantity"] for i in items),
        **totals,
        "constraints": {
            "diet": constraints.diet,
            "excluded_allergens": sorted(constraints.allergens),
            "max_cart_total": constraints.budget,
            "default_budget": constraints.default_budget,
        },
        "validation": {"ok": not problems, "problems": problems},
        "budget_warnings": warnings,
        "scheduled_for": cart.scheduled_for.isoformat() if cart.scheduled_for else None,
        "cooking_note": cart.cooking_note,
    }


# ---------- multiple carts (web app) ----------
MAX_CARTS = 3


def list_carts(db: Session, user: User) -> dict:
    """The active cart plus any parked carts (other restaurants), newest first."""
    active = get_or_create_cart(db, user)
    db.commit()
    parked = db.scalars(select(Cart).where(Cart.user_id == user.id, Cart.is_active.is_(False))
                        .options(selectinload(Cart.items).selectinload(CartItem.dish)).order_by(Cart.updated_at.desc())).all()
    views = [cart_view(db, user, active)] + [cart_view(db, user, c) for c in parked if c.items]
    for v, c in zip(views, [active, *[c for c in parked if c.items]]):
        v["is_active"] = c.is_active
        v["added_at"] = _started(c).isoformat() if c.items else None
    return {"carts": [v for v in views if v["items"] or v["is_active"]], "max_carts": MAX_CARTS}


def _started(cart: Cart):
    """When this restaurant cart was started: its earliest item (the cart row itself may be reused)."""
    return min(i.created_at for i in cart.items)


def activate_restaurant(db: Session, user: User, restaurant_id: str, replace_oldest: bool = False) -> dict:
    """Make the cart for `restaurant_id` the active one, parking the current cart.
    At the cart limit, `replace_oldest` drops the cart that was started first to make room (web app, only after
    the user chose it); otherwise CART_LIMIT names that cart so the app can offer it.
    Switching changes no cart contents, so it never invalidates an open preview of the cart it activates."""
    active = get_or_create_cart(db, user, lock=True)
    if active.items and active.restaurant_id == restaurant_id:
        return list_carts(db, user)
    parked = db.scalars(select(Cart).where(Cart.user_id == user.id, Cart.is_active.is_(False)).with_for_update()
                        .options(selectinload(Cart.items))).all()
    target = next((c for c in parked if c.restaurant_id == restaurant_id and c.items), None)
    if target is None and not active.items:
        return list_carts(db, user)  # the empty active cart simply takes this restaurant's first item
    if target is None and 1 + sum(1 for c in parked if c.items) >= MAX_CARTS:
        oldest = min([active, *[c for c in parked if c.items]], key=_started)
        if not replace_oldest:
            name = oldest.restaurant.name if oldest.restaurant else "your oldest cart"
            raise TwiggyError("CART_LIMIT", f"You can keep up to {MAX_CARTS} restaurant carts. Check out or remove one first.",
                              {"max_carts": MAX_CARTS, "oldest_cart_id": str(oldest.id), "oldest_restaurant_name": name})
        if oldest is active:
            for item in list(active.items):
                db.delete(item)
            active.items.clear()                    # emptied, so it is deleted below like any empty cart
        else:
            parked = [c for c in parked if c is not oldest]
            db.delete(oldest)
    for c in parked:
        if not c.items:
            db.delete(c)  # tidy empty parked carts
    if active.items:
        active.is_active = False  # park it
    else:
        db.delete(active)          # nothing to keep
    db.flush()  # the partial unique index allows one active cart per user
    if target is None:
        target = Cart(user_id=user.id, version=0, request_allergens=[], is_active=True)
        db.add(target)
    else:
        target.is_active = True
    db.commit()
    return list_carts(db, user)


def remove_parked_cart(db: Session, user: User, cart_id: str) -> dict:
    import uuid as _uuid
    try:
        cart = db.get(Cart, _uuid.UUID(cart_id))
    except ValueError:
        cart = None
    if cart is None or cart.user_id != user.id:
        raise TwiggyError("ITEM_NOT_IN_CART", "No such cart.")
    if cart.is_active:
        clear_cart(db, user)
        return list_carts(db, user)
    db.delete(cart)
    db.commit()
    return list_carts(db, user)


def clear_request_constraints(db: Session, user: User) -> dict:
    """Remove per-order restrictions stated in chat. Only ever called from an explicit user action in the app
    (never by the agent or MCP), so the agent's tighten-only rule still holds. The profile still applies."""
    cart = get_or_create_cart(db, user, lock=True)
    cart.request_budget, cart.request_allergens, cart.request_diet = None, [], None
    cart.version += 1
    invalidate_confirmations(db, user.id)
    db.commit()
    db.refresh(cart)
    return cart_view(db, user, cart)
