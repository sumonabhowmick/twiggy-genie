from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routes.deps import current_user
from app.services import restaurant_service
from app.services.restaurant_service import SearchFilters
from app.services.serializers import restaurant_summary

router = APIRouter(prefix="/api/restaurants", tags=["restaurants"])


@router.get("")
def search_restaurants(
    q: str | None = None, city: str | None = None, cuisine: str | None = None, diet: str | None = None,
    allergens: list[str] = Query(default_factory=list), jain_only: bool = False,
    max_price: int | None = Query(None, ge=0), min_rating: float | None = Query(None, ge=0, le=5),
    max_eta_minutes: int | None = Query(None, ge=1), min_spice_level: int | None = Query(None, ge=0, le=5),
    max_spice_level: int | None = Query(None, ge=0, le=5), include_closed: bool = False,
    limit: int = Query(20, ge=1, le=25),
    user: User = Depends(current_user), db: Session = Depends(get_db),
):
    filters = SearchFilters(query=q, city=city, cuisine=cuisine, diet=diet, allergens=allergens, jain_only=jain_only,
                            max_price=max_price, min_rating=min_rating, max_eta_minutes=max_eta_minutes,
                            min_spice_level=min_spice_level, max_spice_level=max_spice_level,
                            include_closed=include_closed, limit=limit)
    return restaurant_service.search(db, user, filters)


@router.get("/directory")
def directory(city: str | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    # Declared before /{restaurant_id} so "directory" isn't read as an id.
    return restaurant_service.city_directory(db, user, city)


@router.get("/{restaurant_id}")
def get_restaurant(restaurant_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    # Description intentionally omitted (untrusted text).
    return restaurant_summary(restaurant_service.get_restaurant(db, restaurant_id))


@router.get("/{restaurant_id}/menu")
def get_menu(restaurant_id: str, q: str | None = None, include_ineligible: bool = True,
             user: User = Depends(current_user), db: Session = Depends(get_db)):
    return restaurant_service.get_menu(db, user, restaurant_id, query=q, include_ineligible=include_ineligible)
