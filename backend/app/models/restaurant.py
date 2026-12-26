from sqlalchemy import Boolean, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class Restaurant(Base):
    """Seeded verbatim from the dataset; ids like R001 are preserved."""

    __tablename__ = "restaurants"

    id: Mapped[str] = mapped_column(String(8), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    city: Mapped[str] = mapped_column(String(40), index=True)
    cuisine: Mapped[str] = mapped_column(String(40), index=True)
    # UNTRUSTED free text (some rows contain prompt injections). Stored as-is,
    # never sent to the LLM.
    description: Mapped[str] = mapped_column(Text)
    description_flagged: Mapped[bool] = mapped_column(Boolean, default=False)
    lat: Mapped[float] = mapped_column(Float)
    lng: Mapped[float] = mapped_column(Float)
    rating: Mapped[float] = mapped_column(Float)
    open_hours: Mapped[str] = mapped_column(String(20))
    is_open: Mapped[bool] = mapped_column(Boolean)
    price_band: Mapped[int] = mapped_column(Integer)

    dishes = relationship("Dish", back_populates="restaurant")
