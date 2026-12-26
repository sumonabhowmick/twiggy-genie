import uuid

from datetime import datetime

from sqlalchemy import ARRAY, Boolean, DateTime, Float, Integer, String, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.common import TimestampMixin, new_uuid

DIETS = ("veg", "jain", "eggetarian", "nonveg")


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str | None] = mapped_column(String(255))  # null for eval users
    city: Mapped[str] = mapped_column(String(40))
    address: Mapped[str] = mapped_column(String(500))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    diet: Mapped[str] = mapped_column(String(20))  # one of DIETS (validated in schemas)
    allergens: Mapped[list[str]] = mapped_column(ARRAY(String), default=list)
    default_budget: Mapped[int] = mapped_column(Integer)  # rupees
    # False until the user picks a budget themselves: an untouched default never triggers budget warnings.
    budget_set: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    pincode: Mapped[str | None] = mapped_column(String(6))
    phone: Mapped[str | None] = mapped_column(String(16))  # +91XXXXXXXXXX; optional (eval users have none)
    is_eval_user: Mapped[bool] = mapped_column(Boolean, default=False)
    # Twiggy One membership (demo: no payment). Active while membership_expires_at is in the future.
    membership_plan: Mapped[str | None] = mapped_column(String(20))
    membership_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
