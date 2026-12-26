"""Group orders: friends add dishes to the host's cart through a shared link.

Safety model: every item still goes through cart_service.update_cart for the HOST (the person who
places and confirms the order), so the host's diet, allergens, budget and restaurant rules apply.
A member's item is additionally checked against the member's own profile, so nobody is served
something they can't eat. Members can change only their own contributions; only the host checks out.
"""
import secrets

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Dish, GroupContribution, GroupOrder, User
from app.services import cart_service, guardrail_service
from app.services.errors import TwiggyError
from app.services.serializers import restaurant_summary


def _get(db: Session, token: str, *, lock: bool = False) -> GroupOrder:
    stmt = select(GroupOrder).where(GroupOrder.id == token).options(
        selectinload(GroupOrder.contributions).selectinload(GroupContribution.user),
        selectinload(GroupOrder.contributions).selectinload(GroupContribution.dish))
    if lock:
        stmt = stmt.with_for_update()
    group = db.scalar(stmt)
    if group is None:
        raise TwiggyError("GROUP_NOT_FOUND", "This group order link is invalid or has ended.")
    return group


def active_for_host(db: Session, host: User) -> GroupOrder | None:
    return db.scalar(select(GroupOrder).where(GroupOrder.host_user_id == host.id, GroupOrder.status.in_(("open", "locked"))))


def create(db: Session, host: User) -> dict:
    existing = active_for_host(db, host)
    if existing:
        return view(db, existing.id, host)
    cart = cart_service.get_or_create_cart(db, host)
    if not cart.items or cart.restaurant is None:
        raise TwiggyError("EMPTY_CART", "Add at least one dish first, so friends know which restaurant to order from.")
    group = GroupOrder(id=secrets.token_urlsafe(12), host_user_id=host.id, status="open")
    db.add(group)
    db.commit()
    return view(db, group.id, host)


def view(db: Session, token: str, viewer: User) -> dict:
    db.expire_all()  # contributions and the host cart may have just changed in this session
    group = _get(db, token)
    host = db.get(User, group.host_user_id)
    cart = cart_service.get_or_create_cart(db, host)
    cart_qty = {i.dish_id: i.quantity for i in cart.items}
    dishes = {i.dish_id: i.dish for i in cart.items}

    members: dict[str, dict] = {}
    claimed: dict[str, int] = {}
    for c in group.contributions:
        qty = min(c.quantity, cart_qty.get(c.dish_id, 0) - claimed.get(c.dish_id, 0))  # host may have removed some
        if qty <= 0:
            continue
        claimed[c.dish_id] = claimed.get(c.dish_id, 0) + qty
        m = members.setdefault(str(c.user_id), {"user_id": str(c.user_id), "name": c.user.name.split()[0], "is_host": False, "items": []})
        m["items"].append({"dish_id": c.dish_id, "name": c.dish.name, "quantity": qty, "unit_price": c.dish.price})
    host_items = [{"dish_id": d, "name": dishes[d].name, "quantity": q - claimed.get(d, 0), "unit_price": dishes[d].price}
                  for d, q in cart_qty.items() if q - claimed.get(d, 0) > 0]
    people = [{"user_id": str(host.id), "name": host.name.split()[0], "is_host": True, "items": host_items}, *members.values()]
    for p in people:
        p["subtotal"] = sum(i["quantity"] * i["unit_price"] for i in p["items"])
    totals = cart_service.cart_totals(host, cart)
    return {
        "token": group.id, "status": group.status, "is_host": viewer.id == host.id, "viewer_id": str(viewer.id),
        "host_name": host.name.split()[0],
        "restaurant": restaurant_summary(cart.restaurant) if cart.restaurant is not None else None,
        "people": people, "item_count": sum(cart_qty.values()), "subtotal": totals["subtotal"],
        "note": "The host reviews and confirms the final order. Items are checked against the host's and your own diet and allergies.",
    }


def set_item(db: Session, token: str, member: User, dish_id: str, quantity: int) -> dict:
    group = _get(db, token, lock=True)
    if group.status != "open":
        raise TwiggyError("GROUP_LOCKED", "The host has locked this group order.")
    host = db.get(User, group.host_user_id)
    dish_id = dish_id.strip().upper()
    dish = db.get(Dish, dish_id)
    if dish is None:
        raise TwiggyError("DISH_NOT_FOUND", f"No dish with id {dish_id!r}.")
    if quantity < 0 or quantity > 20:
        raise TwiggyError("INVALID_QUANTITY", "Quantity must be between 0 and 20.")

    if member.id == host.id:  # the host edits the cart directly
        if quantity == 0:
            cart_service.update_cart(db, host, dish_id=dish_id, operation="remove")
        else:
            cart_service.update_cart(db, host, dish_id=dish_id, quantity=quantity, operation="set")
        return view(db, token, member)

    if quantity > 0:
        own = guardrail_service.dish_violations(dish, guardrail_service.effective_constraints(member, None))
        if own:
            raise TwiggyError(own[0]["code"], "Not added: " + " ".join(v["message"] for v in own) + " (your profile)")

    line = next((c for c in group.contributions if c.user_id == member.id and c.dish_id == dish_id), None)
    old = line.quantity if line else 0
    delta = quantity - old
    if delta == 0:
        return view(db, token, member)
    cart = cart_service.get_or_create_cart(db, host)
    current = next((i.quantity for i in cart.items if i.dish_id == dish_id), 0)
    new_total = max(0, current + delta)
    # Host guardrails, restaurant consistency, budget and versioning all live in update_cart.
    if new_total == 0:
        if current:
            cart_service.update_cart(db, host, dish_id=dish_id, operation="remove")
    else:
        cart_service.update_cart(db, host, dish_id=dish_id, quantity=new_total, operation="set")

    db.expire_all()
    group = _get(db, token, lock=True)
    line = next((c for c in group.contributions if c.user_id == member.id and c.dish_id == dish_id), None)
    if quantity == 0 and line:
        db.delete(line)
    elif line:
        line.quantity = quantity
    else:
        db.add(GroupContribution(group_id=group.id, user_id=member.id, dish_id=dish_id, quantity=quantity))
    db.commit()
    return view(db, token, member)


def set_status(db: Session, token: str, host: User, status: str) -> dict:
    group = _get(db, token, lock=True)
    if group.host_user_id != host.id:
        raise TwiggyError("FORBIDDEN", "Only the host can do that.")
    if status not in ("open", "locked", "closed"):
        raise TwiggyError("VALIDATION_ERROR", "status must be open, locked or closed.")
    group.status = status
    db.commit()
    return view(db, token, host) if status != "closed" else {"token": token, "status": "closed"}


def mark_ordered(db: Session, host: User) -> None:
    """Called inside place_order's transaction."""
    group = active_for_host(db, host)
    if group:
        group.status = "ordered"
