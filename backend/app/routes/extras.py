"""Checkout extras (tip, schedule), favourites, saved addresses, ratings, reviews and group orders."""
from datetime import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routes.deps import current_user
from app.schemas.auth import _valid_phone, _valid_pincode
from app.services.errors import TwiggyError
from app.services import cart_service, checkout_service, engagement_service, geo_service, group_service, suggestion_service, support_service

router = APIRouter(tags=["extras"])


class TipRequest(BaseModel):
    amount: int = Field(ge=0, le=100)


class NoteRequest(BaseModel):
    note: str | None = Field(default=None, max_length=200)


class ScheduleRequest(BaseModel):
    scheduled_for: datetime | None = None   # null = deliver now


class FavouriteRequest(BaseModel):
    restaurant_id: str | None = Field(default=None, max_length=8)
    dish_id: str | None = Field(default=None, max_length=8)
    on: bool = True


class AddressRequest(BaseModel):
    label: str = Field(max_length=20)
    house: str = Field(min_length=1, max_length=120)
    area: str = Field(min_length=3, max_length=300)
    landmark: str | None = Field(default=None, max_length=120)
    receiver_name: str | None = Field(default=None, max_length=120)
    phone: str = Field(max_length=20)
    pincode: str = Field(max_length=10)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)

    @field_validator("phone")
    @classmethod
    def _phone_required(cls, v):
        out = _valid_phone(v)
        if not out:
            raise ValueError("A contact number is required for every address")
        return out

    @field_validator("pincode")
    @classmethod
    def _pincode_required(cls, v):
        out = _valid_pincode(v)
        if not out:
            raise ValueError("A pincode is required for every address")
        return out


class RatingRequest(BaseModel):
    food_rating: int = Field(ge=1, le=5)
    partner_rating: int | None = Field(default=None, ge=1, le=5)
    partner_tags: list[str] = Field(default_factory=list, max_length=6)
    review: str | None = Field(default=None, max_length=500)


class GroupItemRequest(BaseModel):
    dish_id: str = Field(min_length=2, max_length=8)
    quantity: int = Field(ge=0, le=20)


class GroupStatusRequest(BaseModel):
    status: str


# ----- checkout extras -----
@router.post("/api/cart/tip")
def set_tip(body: TipRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return checkout_service.set_tip(db, db.merge(user), body.amount)


@router.post("/api/cart/note")
def set_note(body: NoteRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return checkout_service.set_cooking_note(db, db.merge(user), body.note)


@router.post("/api/cart/schedule")
def set_schedule(body: ScheduleRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return checkout_service.set_schedule(db, db.merge(user), body.scheduled_for)


# ----- favourites -----
@router.get("/api/favourites")
def favourites(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return engagement_service.favourites(db, db.merge(user))


@router.post("/api/favourites")
def toggle_favourite(body: FavouriteRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return engagement_service.toggle_favourite(db, db.merge(user), body.restaurant_id, body.dish_id, body.on)


# ----- saved addresses -----
@router.get("/api/addresses")
def addresses(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"addresses": engagement_service.addresses(db, db.merge(user))}


@router.post("/api/addresses")
def save_address(body: AddressRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"addresses": engagement_service.save_address(db, db.merge(user), **body.model_dump())}


@router.get("/api/geo/pincode/{pincode}")
def pincode_lookup(pincode: str, user: User = Depends(current_user)):
    pin = _valid_pincode(pincode) if pincode.isdigit() and len(pincode) == 6 else None
    found = geo_service.lookup(pin) if pin else None
    if found is None:
        raise TwiggyError("OUT_OF_AREA", "We don't deliver to this pincode yet.")
    return found


@router.get("/api/geo/reverse")
def reverse_lookup(lat: float, lng: float, user: User = Depends(current_user)):
    """After "Detect my current location": served or not, and the pincode/area to pre-fill."""
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise TwiggyError("VALIDATION_ERROR", "Invalid location.")
    return geo_service.reverse(lat, lng)


@router.delete("/api/addresses/{address_id}")
def delete_address(address_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"addresses": engagement_service.delete_address(db, db.merge(user), address_id)}


@router.post("/api/addresses/{address_id}/use")
def use_address(address_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return engagement_service.use_address(db, db.merge(user), address_id)


# ----- ratings & reviews -----
@router.post("/api/orders/{order_id}/rating")
def rate(order_id: str, body: RatingRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return engagement_service.rate_order(db, db.merge(user), order_id, body.food_rating, body.partner_rating,
                                         body.partner_tags, body.review)


@router.get("/api/restaurants/{restaurant_id}/reviews")
def reviews(restaurant_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return engagement_service.restaurant_reviews(db, restaurant_id)


# ----- suggestions (time of day + weather) -----
@router.get("/api/suggestions")
def get_suggestions(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return suggestion_service.suggestions(db, db.merge(user))


# ----- group orders -----
@router.get("/api/groups/active")
def active_group(user: User = Depends(current_user), db: Session = Depends(get_db)):
    user = db.merge(user)
    group = group_service.active_for_host(db, user)
    return {"group": group_service.view(db, group.id, user) if group else None}


@router.post("/api/groups")
def create_group(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return group_service.create(db, db.merge(user))


@router.get("/api/groups/{token}")
def get_group(token: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return group_service.view(db, token, db.merge(user))


@router.post("/api/groups/{token}/items")
def group_item(token: str, body: GroupItemRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return group_service.set_item(db, token, db.merge(user), body.dish_id, body.quantity)


@router.post("/api/groups/{token}/status")
def group_status(token: str, body: GroupStatusRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return group_service.set_status(db, token, db.merge(user), body.status)


# ----- multiple carts -----
class ActivateCartRequest(BaseModel):
    restaurant_id: str = Field(min_length=2, max_length=8)
    replace_oldest: bool = False  # at the cart limit, drop the cart started first (user chose this in the app)


@router.get("/api/carts")
def list_carts(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_service.list_carts(db, db.merge(user))


@router.post("/api/carts/activate")
def activate_cart(body: ActivateCartRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_service.activate_restaurant(db, db.merge(user), body.restaurant_id.strip().upper(), body.replace_oldest)


@router.delete("/api/carts/{cart_id}")
def remove_cart(cart_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_service.remove_parked_cart(db, db.merge(user), cart_id)


# ----- help & support -----
class TicketRequest(BaseModel):
    category: str = Field(default="auto", max_length=30)   # "auto" = infer from the message
    message: str = Field(min_length=2, max_length=1000)
    order_id: str | None = Field(default=None, max_length=64)
    items: list[str] = Field(default_factory=list, max_length=30)   # dish ids, for missing/wrong items


@router.get("/api/support/tickets")
def support_tickets(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return support_service.tickets(db, db.merge(user))


class TicketStatusRequest(BaseModel):
    status: str


@router.patch("/api/support/tickets/{ticket_id}")
def ticket_status(ticket_id: str, body: TicketStatusRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return support_service.set_status(db, db.merge(user), ticket_id, body.status)


@router.post("/api/support/tickets")
def create_ticket(body: TicketRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return support_service.create(db, db.merge(user), body.category, body.message, body.order_id, body.items)
