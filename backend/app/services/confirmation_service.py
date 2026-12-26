"""Confirmation IDs: the code-level contract that place_order can't bypass.

preview_order -> issue(): a random, single-use ticket bound to
    user + cart id + cart version + cart content hash + profile hash + total, 5 min TTL.
place_order  -> the order service locks and re-verifies every binding.

Why in code, not in the prompt: an LLM (ours or an external MCP client's) can
be confused or prompt-injected into "placing" an order. The server refuses
unless a fresh preview of this exact cart exists. Note: a confirmation id
proves that a preview of the *current* cart happened. It cannot by itself prove
a human said yes. Genie adds that guarantee (see agents/graph.py). External
clients are responsible for their own consent UI.
"""
import hashlib
import json
import secrets

from sqlalchemy import update
from datetime import timedelta

from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Cart, OrderConfirmation, User
from app.models.common import utcnow


def cart_hash(cart: Cart) -> str:
    payload = {
        "restaurant_id": cart.restaurant_id,
        "items": sorted((item.dish_id, item.quantity) for item in cart.items),
        "request_budget": cart.request_budget,
        "request_allergens": sorted(cart.request_allergens or []),
        "request_diet": cart.request_diet,
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def profile_hash(user: User) -> str:
    """Hash of every profile field that affects safety, price checks or delivery."""
    payload = {
        "diet": user.diet,
        "allergens": sorted(user.allergens or []),
        "address": user.address,
        "pincode": user.pincode,
        "lat": round(user.latitude, 6),
        "lng": round(user.longitude, 6),
        "default_budget": user.default_budget,
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def issue(db: Session, user: User, cart: Cart, total_amount: int) -> OrderConfirmation:
    """Create and persist a new confirmation (caller commits). Older unused confirmations for the SAME
    cart are invalidated first, so only the latest preview of a cart can be used. (Previews of a user's
    other parked restaurant carts stay valid; any cart content change still voids them all.)"""
    settings = get_settings()
    now = utcnow()
    db.execute(
        update(OrderConfirmation)
        .where(OrderConfirmation.user_id == user.id, OrderConfirmation.cart_id == cart.id,
               OrderConfirmation.consumed_at.is_(None), OrderConfirmation.invalidated_at.is_(None))
        .values(invalidated_at=now)
    )
    confirmation = OrderConfirmation(
        id="cnf_" + secrets.token_urlsafe(24),
        user_id=user.id,
        cart_id=cart.id,
        cart_version=cart.version,
        cart_hash=cart_hash(cart),
        profile_hash=profile_hash(user),
        total_amount=total_amount,
        requires_high_value_confirmation=total_amount > settings.high_value_order_threshold,
        exceeds_default_budget=user.budget_set and total_amount > user.default_budget,
        expires_at=now + timedelta(seconds=settings.confirmation_ttl_seconds),
        created_at=now,
    )
    db.add(confirmation)
    return confirmation
