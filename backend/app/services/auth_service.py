"""Signup, login, profile and evaluation users."""
import secrets
import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import User
from app.security.jwt import create_access_token, user_id_from_token
from app.security.passwords import hash_password, verify_password
from app.services import offers_service
from app.services.cart_service import invalidate_confirmations
from app.services.errors import TwiggyError
from app.utils.distance import CITY_CENTERS, PINCODE_PREFIXES, SERVICE_RADIUS_KM, nearest_city
from app.utils.normalization import normalize_allergens, normalize_city

# Fields whose change must void any pending order confirmation.
SAFETY_FIELDS = {"diet", "allergens", "address", "latitude", "longitude", "default_budget", "city", "pincode"}


def _coords(city: str, lat: float | None, lng: float | None) -> tuple[float, float]:
    if lat is not None and lng is not None:
        return lat, lng
    return CITY_CENTERS[city]


def signup(db: Session, *, name: str, email: str, password: str, city: str, address: str, diet: str,
           allergens: list[str], default_budget: int, latitude: float | None = None,
           longitude: float | None = None, phone: str | None = None, pincode: str | None = None,
           budget_set: bool = True) -> tuple[User, str]:
    city = normalize_city(city)
    if latitude is not None or pincode:
        loc = check_location({"latitude": latitude, "longitude": longitude, "pincode": pincode, "city": city}, city)
        city = loc["city"]
    lat, lng = _coords(city, latitude, longitude)
    user = User(
        name=name.strip(), email=email.strip().lower(), password_hash=hash_password(password), city=city,
        address=address.strip(), latitude=lat, longitude=lng, diet=diet,
        allergens=normalize_allergens(allergens), default_budget=default_budget, phone=phone, pincode=pincode,
        budget_set=budget_set,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise TwiggyError("EMAIL_TAKEN", "An account with this email already exists.")
    return user, create_access_token(user.id)


def set_password(db: Session, user: User, password: str) -> None:
    user.password_hash = hash_password(password)
    invalidate_confirmations(db, user.id)  # a password change voids open order previews too
    db.commit()


def check_password(db: Session, email: str, password: str) -> User:
    user = db.scalar(select(User).where(User.email == email.strip().lower()))
    # Same error for unknown email and wrong password (no account enumeration).
    if user is None or not verify_password(password, user.password_hash):
        raise TwiggyError("INVALID_CREDENTIALS", "Incorrect email or password.")
    return user


def login(db: Session, email: str, password: str) -> tuple[User, str]:
    user = check_password(db, email, password)
    return user, create_access_token(user.id)


def create_eval_user(db: Session, *, diet: str, allergens: list[str], city: str, budget: int) -> str:
    """Fresh, isolated user for automated tests. Lives at the documented city centre."""
    city = normalize_city(city)
    lat, lng = CITY_CENTERS[city]
    suffix = uuid.uuid4().hex[:12]
    user = User(
        name=f"Eval User {suffix[:6]}", email=f"eval-{suffix}@eval.twiggy.local", password_hash=None,
        city=city, address=f"{city} city centre (eval user)", latitude=lat, longitude=lng, diet=diet,
        allergens=normalize_allergens(allergens), default_budget=budget, is_eval_user=True,
    )
    db.add(user)
    db.commit()
    return create_access_token(user.id, get_settings().eval_token_expire_minutes)


def user_from_token(db: Session, token: str | None) -> User:
    user_id = user_id_from_token(token or "")
    user = db.get(User, user_id) if user_id else None
    if user is None:
        raise TwiggyError("UNAUTHORIZED", "Missing, invalid or expired bearer token.")
    return user


def check_location(changes: dict, current_city: str) -> dict:
    """Exact coordinates pick the city automatically (and must be in a served area); pincode must match the city."""
    lat, lng = changes.get("latitude"), changes.get("longitude")
    if lat is not None and lng is not None:
        city, km = nearest_city(lat, lng)
        if km > SERVICE_RADIUS_KM:
            raise TwiggyError("OUT_OF_AREA", "Twiggy delivers only in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. "
                                             "This location is outside our delivery area.")
        changes["city"] = city
    elif (lat is None) != (lng is None):
        raise TwiggyError("VALIDATION_ERROR", "Send both latitude and longitude.")
    pincode = changes.get("pincode")
    city = changes.get("city") or current_city
    if pincode and city in PINCODE_PREFIXES and not pincode.startswith(PINCODE_PREFIXES[city]):
        raise TwiggyError("VALIDATION_ERROR", f"{pincode} isn't a {city} pincode. Please check it.")
    return changes


def update_profile(db: Session, user: User, changes: dict) -> User:
    changes = check_location(dict(changes), user.city)
    if "city" in changes and changes["city"]:
        changes["city"] = normalize_city(changes["city"])
    if "allergens" in changes and changes["allergens"] is not None:
        changes["allergens"] = normalize_allergens(changes["allergens"])
    # City change without explicit coordinates -> move to that city's centre.
    if changes.get("city") and changes["city"] != user.city and not changes.get("address"):
        # The old street address and pincode belong to the old city: never show "MG Road, Hyderabad".
        changes["address"], changes["pincode"] = "", None
    if changes.get("city") and changes["city"] != user.city and changes.get("latitude") is None:
        changes["latitude"], changes["longitude"] = CITY_CENTERS[changes["city"]]
    if changes.get("default_budget") is not None and changes["default_budget"] != user.default_budget:
        user.budget_set = True   # the user picked a budget
    touched_safety = False
    clear_pincode = "pincode" in changes and changes["pincode"] is None and changes.get("address") == ""
    if clear_pincode and user.pincode is not None:
        user.pincode = None
    for key, value in changes.items():
        if value is None or not hasattr(user, key):
            continue
        if getattr(user, key) != value:
            setattr(user, key, value)
            touched_safety |= key in SAFETY_FIELDS
    if touched_safety:
        invalidate_confirmations(db, user.id)
    db.commit()
    db.refresh(user)
    return user


def profile_view(user: User) -> dict:
    return {
        "id": str(user.id), "name": user.name, "email": user.email, "city": user.city, "address": user.address,
        "latitude": user.latitude, "longitude": user.longitude, "diet": user.diet,
        "allergens": list(user.allergens or []), "default_budget": user.default_budget, "budget_set": user.budget_set,
        "is_eval_user": user.is_eval_user,
        "phone": user.phone,
        "pincode": user.pincode,
        "location_precise": (user.latitude, user.longitude) != CITY_CENTERS.get(user.city),
        "is_member": offers_service.is_member(user),
        "membership_expires_at": user.membership_expires_at.isoformat() if offers_service.is_member(user) else None,
    }


def random_password() -> str:
    return secrets.token_urlsafe(16)
