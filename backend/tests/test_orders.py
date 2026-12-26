"""Lifecycle simulator and cancellation rules."""
from datetime import timedelta

from sqlalchemy import update

from app.models import Order
from app.models.common import utcnow
from conftest import auth, make_token


def place_order(client):
    h = auth(make_token(client))
    client.post("/api/cart/items", json={"dish_id": "D0005"}, headers=h)
    cid = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    return h, client.post("/api/orders/place", json={"confirmation_id": cid}, headers=h).json()


def age(db, order_id, minutes_simulated):
    from app.config import get_settings
    real = timedelta(seconds=minutes_simulated * 60 / get_settings().order_simulation_speed)
    db.execute(update(Order).where(Order.id == order_id).values(placed_at=utcnow() - real))
    db.commit()


def test_lifecycle_progresses_forward_only(client, db):
    h, order = place_order(client)
    eta = order["estimated_delivery_minutes"]
    age(db, order["order_id"], eta * 0.3)
    tracked = client.get(f"/api/orders/{order['order_id']}", headers=h).json()
    assert tracked["status"] == "PREPARING"
    assert [e["status"] for e in tracked["timeline"]] == ["PLACED", "ACCEPTED", "PREPARING"]
    age(db, order["order_id"], eta + 1)
    tracked = client.get(f"/api/orders/{order['order_id']}", headers=h).json()
    assert tracked["status"] == "DELIVERED" and tracked["remaining_minutes"] == 0
    assert [e["status"] for e in tracked["timeline"]] == ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]


def test_cancel_before_dispatch(client):
    h, order = place_order(client)
    r = client.post(f"/api/orders/{order['order_id']}/cancel", json={"reason": "changed my mind"}, headers=h)
    assert r.status_code == 200 and r.json()["status"] == "CANCELLED"
    again = client.get(f"/api/orders/{order['order_id']}", headers=h).json()
    assert again["status"] == "CANCELLED"  # never resurrected by the simulator


def test_cancel_after_dispatch_rejected(client, db):
    h, order = place_order(client)
    age(db, order["order_id"], order["estimated_delivery_minutes"] * 0.7)
    r = client.post(f"/api/orders/{order['order_id']}/cancel", headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "CANCELLATION_NOT_ALLOWED"


def test_track_latest_and_unknown(client):
    h, order = place_order(client)
    from app.services import order_service  # noqa: F401
    assert client.get("/api/orders/not-a-uuid", headers=h).json()["error"]["code"] == "ORDER_NOT_FOUND"
    assert client.get("/api/orders", headers=h).json()["orders"][0]["order_id"] == order["order_id"]
