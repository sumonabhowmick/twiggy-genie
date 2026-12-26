from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routes.deps import current_user
from app.schemas.cart import CartItemRequest, CartQuantityUpdate
from app.services import cart_service

router = APIRouter(prefix="/api/cart", tags=["cart"])


@router.get("")
def view_cart(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_service.cart_view(db, user)


@router.post("/items")
def add_item(body: CartItemRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_service.update_cart(db, user, **body.model_dump())


@router.patch("/items/{dish_id}")
def set_quantity(dish_id: str, body: CartQuantityUpdate, user: User = Depends(current_user),
                 db: Session = Depends(get_db)):
    return cart_service.update_cart(db, user, dish_id=dish_id, quantity=body.quantity, operation="set")


@router.delete("/items/{dish_id}")
def remove_item(dish_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_service.update_cart(db, user, dish_id=dish_id, operation="remove")


@router.delete("/constraints")
def clear_constraints(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_service.clear_request_constraints(db, user)


@router.delete("")
def clear(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_service.clear_cart(db, user)
