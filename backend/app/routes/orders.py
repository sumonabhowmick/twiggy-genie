import asyncio
import json

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.database import get_db, session_scope
from app.models import User
from app.routes.deps import current_user
from app.schemas.order import CancelOrderRequest, PlaceOrderRequest
from app.services import order_service
from app.services.errors import TwiggyError

router = APIRouter(prefix="/api/orders", tags=["orders"])


@router.post("/preview")
def preview(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return order_service.preview_order(db, user)


@router.post("/place")
def place(body: PlaceOrderRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return order_service.place_order(db, user, body.confirmation_id, high_value_acknowledged=body.high_value_acknowledged,
                                     budget_acknowledged=body.budget_acknowledged)


@router.get("")
def list_orders(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"orders": order_service.list_orders(db, user)}


@router.get("/{order_id}")
def get_order(order_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return order_service.track_order(db, user, order_id)


@router.post("/{order_id}/cancel")
def cancel(order_id: str, body: CancelOrderRequest | None = None, user: User = Depends(current_user),
           db: Session = Depends(get_db)):
    return order_service.cancel_order(db, user, order_id, body.reason if body else None)


@router.get("/{order_id}/stream")
async def stream(order_id: str, request: Request, user: User = Depends(current_user)):
    """Server-Sent Events: pushes the order whenever its (simulated) status changes."""
    user_id = user.id

    def snapshot() -> dict:
        with session_scope() as db:
            return order_service.track_order(db, db.get(User, user_id), order_id)

    first = await asyncio.to_thread(snapshot)  # raises ORDER_NOT_FOUND before streaming starts

    async def events():
        last_status = None
        order = first
        while True:
            if order["status"] != last_status:
                last_status = order["status"]
                yield f"event: order_status\ndata: {json.dumps(order)}\n\n"
            if order["status"] in ("DELIVERED", "CANCELLED") or await request.is_disconnected():
                yield "event: done\ndata: {}\n\n"
                return
            await asyncio.sleep(2)
            try:
                order = await asyncio.to_thread(snapshot)
            except TwiggyError as exc:
                yield f"event: error\ndata: {json.dumps(exc.to_dict())}\n\n"
                return

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
