"""Favourites, saved addresses, order ratings and restaurant reviews."""
import re
import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Dish, Favourite, Order, OrderRating, Restaurant, SavedAddress, User
from app.services import auth_service, geo_service
from app.services.errors import TwiggyError
from app.services.serializers import restaurant_summary

PARTNER_TAGS = ("On time", "Polite", "Handled food with care", "Followed instructions", "Late", "Food spilled")
ADDRESS_LABELS = ("Home", "Work", "Friends & Family", "Other")
MAX_ADDRESSES = 10


# ---------- favourites ----------

def favourites(db: Session, user: User) -> dict:
    rows = db.scalars(select(Favourite).where(Favourite.user_id == user.id).order_by(Favourite.created_at.desc())).all()
    restaurants, dishes = [], []
    for f in rows:
        if f.restaurant_id:
            r = db.get(Restaurant, f.restaurant_id)
            top = db.scalars(select(Dish.name).where(Dish.restaurant_id == r.id).order_by(Dish.rating.desc()).limit(3)).all()
            restaurants.append({**restaurant_summary(r), "top_dishes": top})
        else:
            d = db.get(Dish, f.dish_id)
            dishes.append({"dish_id": d.id, "name": d.name, "price": d.price, "veg_type": d.veg_type, "rating": d.rating,
                           "restaurant_id": d.restaurant_id, "restaurant_name": d.restaurant.name})
    return {"restaurants": restaurants, "dishes": dishes,
            "restaurant_ids": [r["restaurant_id"] for r in restaurants], "dish_ids": [d["dish_id"] for d in dishes]}


def toggle_favourite(db: Session, user: User, restaurant_id: str | None, dish_id: str | None, on: bool) -> dict:
    if bool(restaurant_id) == bool(dish_id):
        raise TwiggyError("VALIDATION_ERROR", "Give exactly one of restaurant_id or dish_id.")
    if restaurant_id and db.get(Restaurant, restaurant_id) is None:
        raise TwiggyError("RESTAURANT_NOT_FOUND", f"No restaurant {restaurant_id!r}.")
    if dish_id and db.get(Dish, dish_id) is None:
        raise TwiggyError("DISH_NOT_FOUND", f"No dish {dish_id!r}.")
    target = Favourite.restaurant_id == restaurant_id if restaurant_id else Favourite.dish_id == dish_id
    existing = db.scalar(select(Favourite).where(Favourite.user_id == user.id, target))
    if on and existing is None:
        db.add(Favourite(user_id=user.id, restaurant_id=restaurant_id, dish_id=dish_id))
    elif not on and existing is not None:
        db.delete(existing)
    db.commit()
    return favourites(db, user)


# ---------- saved addresses ----------

def _address_view(a: SavedAddress) -> dict:
    return {"id": str(a.id), "label": a.label, "city": a.city, "address": a.address, "house": a.house, "area": a.area,
            "landmark": a.landmark, "receiver_name": a.receiver_name, "phone": a.phone, "pincode": a.pincode,
            "latitude": a.latitude, "longitude": a.longitude, "location_source": a.location_source}


def addresses(db: Session, user: User) -> list[dict]:
    rows = db.scalars(select(SavedAddress).where(SavedAddress.user_id == user.id).order_by(SavedAddress.created_at)).all()
    return [_address_view(a) for a in rows]


def save_address(db: Session, user: User, *, label: str, house: str, area: str, pincode: str, phone: str,
                 landmark: str | None = None, receiver_name: str | None = None,
                 latitude: float | None = None, longitude: float | None = None) -> list[dict]:
    """Every address has a pincode, a contact phone and an identified location (GPS pin, or the pincode's location)."""
    # Home / Work / Friends & Family / Other, or the user's own name for an "Other" address ("Gym", "Mom's place").
    label = " ".join(label.split())
    if label not in ADDRESS_LABELS and not re.fullmatch(r"[\w][\w '&.\-]{0,19}", label):
        raise TwiggyError("VALIDATION_ERROR", "Give the address a short name (up to 20 letters).")
    if len(house.strip()) < 1 or len(area.strip()) < 3:
        raise TwiggyError("VALIDATION_ERROR", "Please enter the house/flat number and the area.")
    found = geo_service.lookup(pincode)
    if found is None:
        raise TwiggyError("OUT_OF_AREA", f"We don't deliver to pincode {pincode} yet. Twiggy serves Bengaluru, Mumbai, "
                                         "Delhi, Hyderabad, Chennai and Pune.")
    city = found["city"]
    if latitude is not None and longitude is not None:
        auth_service.check_location({"latitude": latitude, "longitude": longitude, "pincode": pincode, "city": city}, city)
        source = "gps"
    else:
        spot = geo_service.locate_area(area, pincode, city, (found["latitude"], found["longitude"]))
        if spot:  # the street/area itself, more precise than the pincode's centre
            (latitude, longitude), source = spot, "address"
        else:
            latitude, longitude = found["latitude"], found["longitude"]
            source = "pincode" if found["precise"] else "approximate"
    # Saving never replaces another address: any number per city and label (two "Home"s are fine), up to the limit.
    if db.scalar(select(func.count()).select_from(SavedAddress).where(SavedAddress.user_id == user.id)) >= MAX_ADDRESSES:
        raise TwiggyError("VALIDATION_ERROR", f"You can save up to {MAX_ADDRESSES} addresses.")
    full = f"{house.strip()}, {area.strip()}" + (f" (near {landmark.strip()})" if landmark and landmark.strip() else "")
    db.add(SavedAddress(user_id=user.id, label=label, city=city, address=full[:500], house=house.strip(), area=area.strip(),
                        landmark=(landmark or "").strip() or None, receiver_name=(receiver_name or "").strip() or None,
                        phone=phone, pincode=pincode, latitude=latitude, longitude=longitude, location_source=source))
    db.commit()
    return addresses(db, user)


def _own_address(db: Session, user: User, address_id: str) -> SavedAddress:
    try:
        a = db.get(SavedAddress, uuid.UUID(address_id))
    except ValueError:
        a = None
    if a is None or a.user_id != user.id:
        raise TwiggyError("ADDRESS_NOT_FOUND", "No such saved address.")
    return a


def delete_address(db: Session, user: User, address_id: str) -> list[dict]:
    a = _own_address(db, user, address_id)
    if a.address == user.address and a.city == user.city:
        # Deleting the address you're delivering to also stops delivering there.
        auth_service.update_profile(db, user, {"address": "", "pincode": None})
        db.refresh(a)
    db.delete(a)
    db.commit()
    return addresses(db, user)


def use_address(db: Session, user: User, address_id: str) -> dict:
    """Deliver to a saved address: it becomes the profile address (which voids open previews)."""
    a = _own_address(db, user, address_id)
    changes = {"city": a.city, "address": a.address, "pincode": a.pincode}
    if a.latitude is not None and a.longitude is not None:
        changes["latitude"], changes["longitude"] = a.latitude, a.longitude
    if a.phone:
        changes["phone"] = a.phone  # this address's contact number becomes the delivery contact
    updated = auth_service.update_profile(db, user, changes)
    return auth_service.profile_view(updated)


# ---------- ratings ----------

def rating_view(r: OrderRating | None) -> dict | None:
    if r is None:
        return None
    return {"food_rating": r.food_rating, "partner_rating": r.partner_rating, "partner_tags": list(r.partner_tags or []),
            "review": r.review, "created_at": r.created_at.isoformat()}


def rate_order(db: Session, user: User, order_id: str, food: int, partner: int | None, tags: list[str], review: str | None) -> dict:
    try:
        order = db.get(Order, uuid.UUID(order_id))
    except ValueError:
        order = None
    if order is None or order.user_id != user.id:
        raise TwiggyError("ORDER_NOT_FOUND", "No matching order for this user.")
    from app.services import simulator_service
    if simulator_service.refresh_status(order):
        db.commit()
    if order.status != "DELIVERED":
        raise TwiggyError("RATING_NOT_ALLOWED", "You can rate an order once it has been delivered.")
    if not 1 <= food <= 5 or (partner is not None and not 1 <= partner <= 5):
        raise TwiggyError("VALIDATION_ERROR", "Ratings must be between 1 and 5.")
    tags = [t for t in tags if t in PARTNER_TAGS][:5]
    rating = db.scalar(select(OrderRating).where(OrderRating.order_id == order.id))
    if rating is None:
        rating = OrderRating(order_id=order.id, user_id=user.id, restaurant_id=order.restaurant_id)
        db.add(rating)
    rating.food_rating, rating.partner_rating, rating.partner_tags = food, partner, tags
    rating.review = (review or "").strip()[:500] or None
    db.commit()
    return rating_view(rating)


def order_rating(db: Session, order_id) -> dict | None:
    return rating_view(db.scalar(select(OrderRating).where(OrderRating.order_id == order_id)))


def restaurant_reviews(db: Session, restaurant_id: str) -> dict:
    """Twiggy customers' ratings, shown separately; the dataset rating is never changed."""
    rows = db.scalars(select(OrderRating).where(OrderRating.restaurant_id == restaurant_id).order_by(OrderRating.created_at.desc())).all()
    recent = []
    for r in rows:
        if r.review and len(recent) < 10:
            name = db.get(User, r.user_id).name.split()[0]
            recent.append({"name": name, "food_rating": r.food_rating, "review": r.review, "created_at": r.created_at.isoformat()})
    return {"count": len(rows), "average": round(sum(r.food_rating for r in rows) / len(rows), 1) if rows else None, "recent": recent}
