"""Coupons and Twiggy One membership (REST only; prices themselves are computed in cart_service)."""
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routes.deps import current_user
from app.services import cart_service, offers_service

router = APIRouter(tags=["offers"])


class CouponRequest(BaseModel):
    code: str = Field(min_length=2, max_length=20)


class JoinRequest(BaseModel):
    plan: str = Field(min_length=1, max_length=20)


def _locked_cart(db: Session, user: User):
    cart = cart_service.get_or_create_cart(db, user, lock=True)
    return cart, cart_service._subtotal(cart)


@router.get("/api/offers")
def list_offers(user: User = Depends(current_user), db: Session = Depends(get_db)):
    user = db.merge(user)
    cart = cart_service.get_or_create_cart(db, user)
    return offers_service.list_offers(db, user, cart, cart_service._subtotal(cart))


@router.post("/api/cart/coupon")
def apply_coupon(body: CouponRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user = db.merge(user)
    cart, subtotal = _locked_cart(db, user)
    try:
        offers_service.apply_coupon(db, user, cart, body.code, subtotal)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(cart)
    return cart_service.cart_view(db, user, cart)


@router.delete("/api/cart/coupon")
def remove_coupon(user: User = Depends(current_user), db: Session = Depends(get_db)):
    user = db.merge(user)
    cart, _ = _locked_cart(db, user)
    offers_service.remove_coupon(db, user, cart)
    db.commit()
    db.refresh(cart)
    return cart_service.cart_view(db, user, cart)


@router.get("/api/membership")
def membership(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return offers_service.membership_view(db.merge(user), db)


@router.post("/api/membership/join")
def join(body: JoinRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return offers_service.join(db, db.merge(user), body.plan)


@router.post("/api/membership/cancel")
def cancel(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return offers_service.cancel(db, db.merge(user))
