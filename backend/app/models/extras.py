"""Customer features around ordering: favourites, saved addresses, ratings and group orders.
None of these change dataset values (restaurant ratings stay as supplied)."""
import uuid
from datetime import datetime

from sqlalchemy import ARRAY, CheckConstraint, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.common import new_uuid, utcnow


class Favourite(Base):
    __tablename__ = "favourites"
    __table_args__ = (
        UniqueConstraint("user_id", "restaurant_id", "dish_id", name="uq_favourite"),
        CheckConstraint("(restaurant_id IS NULL) <> (dish_id IS NULL)", name="ck_favourite_one_target"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    restaurant_id: Mapped[str | None] = mapped_column(ForeignKey("restaurants.id"))
    dish_id: Mapped[str | None] = mapped_column(ForeignKey("dishes.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SavedAddress(Base):
    __tablename__ = "saved_addresses"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    label: Mapped[str] = mapped_column(String(20))          # Home | Work | Friends & Family | Other
    city: Mapped[str] = mapped_column(String(40))
    address: Mapped[str] = mapped_column(String(500))
    house: Mapped[str | None] = mapped_column(String(120))  # house / flat / floor no.
    area: Mapped[str | None] = mapped_column(String(300))   # apartment / road / area
    landmark: Mapped[str | None] = mapped_column(String(120))
    receiver_name: Mapped[str | None] = mapped_column(String(120))
    location_source: Mapped[str | None] = mapped_column(String(12))  # gps | address | pincode | approximate
    phone: Mapped[str | None] = mapped_column(String(16))   # who the rider calls at this address
    pincode: Mapped[str | None] = mapped_column(String(6))
    latitude: Mapped[float | None] = mapped_column(Float)    # exact location if the user shared it
    longitude: Mapped[float | None] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class OrderRating(Base):
    __tablename__ = "order_ratings"
    __table_args__ = (
        CheckConstraint("food_rating BETWEEN 1 AND 5", name="ck_food_rating"),
        CheckConstraint("partner_rating IS NULL OR partner_rating BETWEEN 1 AND 5", name="ck_partner_rating"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), unique=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    restaurant_id: Mapped[str] = mapped_column(ForeignKey("restaurants.id"), index=True)
    food_rating: Mapped[int] = mapped_column(Integer)
    partner_rating: Mapped[int | None] = mapped_column(Integer)
    partner_tags: Mapped[list[str]] = mapped_column(ARRAY(String), default=list)
    review: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class GroupOrder(Base):
    """A shareable link onto the host's cart. The host's profile and guardrails govern the order."""
    __tablename__ = "group_orders"

    id: Mapped[str] = mapped_column(String(24), primary_key=True)         # unguessable share token
    host_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(12), default="open")      # open | locked | ordered | closed
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    contributions = relationship("GroupContribution", back_populates="group", cascade="all, delete-orphan")
    host = relationship("User")


class GroupContribution(Base):
    """How many of each dish a non-host member put into the host's cart."""
    __tablename__ = "group_contributions"
    __table_args__ = (UniqueConstraint("group_id", "user_id", "dish_id", name="uq_group_member_dish"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    group_id: Mapped[str] = mapped_column(ForeignKey("group_orders.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id"))
    quantity: Mapped[int] = mapped_column(Integer)

    group = relationship("GroupOrder", back_populates="contributions")
    user = relationship("User")
    dish = relationship("Dish")


class SupportTicket(Base):
    """Help requests. In this demo they are answered automatically (and say so)."""
    __tablename__ = "support_tickets"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    order_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    category: Mapped[str] = mapped_column(String(30))
    message: Mapped[str] = mapped_column(String(1000))
    status: Mapped[str] = mapped_column(String(12), default="resolved")   # open | resolved
    reply: Mapped[str] = mapped_column(String(1000))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class LoginOtp(Base):
    """Emailed one-time codes: the second login step (purpose "login", tied to the user who passed the password
    check) and email verification at signup (purpose "signup", tied to the email; no user exists yet).
    Only a keyed hash of the code is stored; each code works once, for a few minutes."""
    __tablename__ = "login_otps"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(320), index=True, default="")
    purpose: Mapped[str] = mapped_column(String(16), default="login")
    code_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
