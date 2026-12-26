import uuid

from datetime import datetime

from sqlalchemy import ARRAY, Boolean, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.common import TimestampMixin, new_uuid


class Cart(TimestampMixin, Base):
    """One restaurant per cart; exactly one ACTIVE cart per user (partial unique index).
    A user may also keep up to two parked carts from other restaurants. Every tool, the agent and
    checkout act on the active cart only, so "one cart, one restaurant, one order" still holds.

    `version` increments on every change; confirmations are bound to it.
    The request_* columns hold per-order constraints a user stated in chat
    ("under 300", "no peanuts", "I'm vegetarian"). They can only TIGHTEN the
    profile and are re-checked on every cart change.
    """

    __tablename__ = "carts"
    __table_args__ = (Index("uq_carts_one_active_per_user", "user_id", unique=True, postgresql_where=text("is_active")),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    restaurant_id: Mapped[str | None] = mapped_column(ForeignKey("restaurants.id"))
    version: Mapped[int] = mapped_column(Integer, default=0)
    request_budget: Mapped[int | None] = mapped_column(Integer)
    request_allergens: Mapped[list[str]] = mapped_column(ARRAY(String), default=list)
    request_diet: Mapped[str | None] = mapped_column(String(20))
    # Coupon the user chose. Re-validated on every total computation; it can only lower the total.
    coupon_code: Mapped[str | None] = mapped_column(String(20))
    # Opt-in extras chosen at checkout; both bump the version (and void previews) when changed.
    tip_amount: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    cooking_note: Mapped[str | None] = mapped_column(String(200))  # e.g. "less oil, no onion"; shown in the preview
    scheduled_for: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    items = relationship("CartItem", back_populates="cart", cascade="all, delete-orphan", order_by="CartItem.created_at")
    restaurant = relationship("Restaurant")


class CartItem(TimestampMixin, Base):
    __tablename__ = "cart_items"
    __table_args__ = (UniqueConstraint("cart_id", "dish_id", name="uq_cart_dish"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    cart_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"), index=True)
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id"))
    quantity: Mapped[int] = mapped_column(Integer)

    cart = relationship("Cart", back_populates="items")
    dish = relationship("Dish")
