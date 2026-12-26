"""The confirmation contract: place_order never succeeds without a valid, fresh, matching preview."""
import threading
from datetime import timedelta

from sqlalchemy import update

from app.models import OrderConfirmation
from app.models.common import utcnow
from conftest import auth, make_token


def setup_cart(client, dish="D0005", qty=1, **profile):
    h = auth(make_token(client, **profile))
    assert client.post("/api/cart/items", json={"dish_id": dish, "quantity": qty}, headers=h).status_code == 200
    return h


def place(client, h, cid, **flags):
    return client.post("/api/orders/place", json={"confirmation_id": cid, **flags}, headers=h)


def test_place_requires_confirmation(client):
    h = setup_cart(client)
    assert client.post("/api/orders/place", json={}, headers=h).status_code == 422
    r = place(client, h, "cnf_made_up_by_llm")
    assert r.status_code == 404 and r.json()["error"]["code"] == "CONFIRMATION_INVALID"


def test_empty_cart_preview_rejected(client):
    h = auth(make_token(client))
    assert client.post("/api/orders/preview", headers=h).json()["error"]["code"] == "EMPTY_CART"


def test_successful_order_and_replay(client):
    h = setup_cart(client)
    preview = client.post("/api/orders/preview", headers=h).json()
    assert preview["confirmation_id"].startswith("cnf_") and preview["total_amount"] == 316
    assert preview["delivery_address"] and preview["eta_minutes"] > 0
    order = place(client, h, preview["confirmation_id"])
    assert order.status_code == 200 and order.json()["status"] == "PLACED" and order.json()["total_amount"] == 316
    assert client.get("/api/cart", headers=h).json()["items"] == []
    replay = place(client, h, preview["confirmation_id"])
    assert replay.json()["error"]["code"] == "CONFIRMATION_ALREADY_USED"


def test_expired_confirmation(client, db):
    h = setup_cart(client)
    cid = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    db.execute(update(OrderConfirmation).where(OrderConfirmation.id == cid).values(expires_at=utcnow() - timedelta(seconds=1)))
    db.commit()
    assert place(client, h, cid).json()["error"]["code"] == "CONFIRMATION_EXPIRED"


def test_cart_change_after_preview_invalidates(client):
    h = setup_cart(client, budget=1000)
    cid = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    client.patch("/api/cart/items/D0005", json={"quantity": 2}, headers=h)
    assert place(client, h, cid).json()["error"]["code"] == "CART_CHANGED"
    # a new preview works
    new = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    assert place(client, h, new).status_code == 200


def test_new_preview_voids_old_one(client):
    h = setup_cart(client)
    first = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    second = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    assert place(client, h, first).json()["error"]["code"] == "CART_CHANGED"
    assert place(client, h, second).status_code == 200


def test_profile_change_after_preview_invalidates(client):
    h = setup_cart(client)
    cid = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    client.patch("/api/profile", json={"address": "Somewhere else 42"}, headers=h)
    assert place(client, h, cid).status_code in (409,)


def test_high_value_needs_acknowledgement(client):
    h = setup_cart(client, dish="D0001", qty=6, budget=5000)  # 6 x 343 + 30 = 2088
    preview = client.post("/api/orders/preview", headers=h).json()
    assert preview["requires_high_value_confirmation"] is True and preview["total_amount"] == 2088
    assert "high_value_acknowledged" in preview["required_acknowledgements"]
    r = place(client, h, preview["confirmation_id"])
    assert r.status_code == 428 and r.json()["error"]["code"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"
    assert place(client, h, preview["confirmation_id"], high_value_acknowledged=True).status_code == 200


def test_default_budget_needs_acknowledgement(client):
    h = setup_cart(client, dish="D0001", qty=2, budget=500)  # 716 > 500
    preview = client.post("/api/orders/preview", headers=h).json()
    assert preview["exceeds_default_budget"] and not preview["requires_high_value_confirmation"]
    assert place(client, h, preview["confirmation_id"]).json()["error"]["code"] == "BUDGET_CONFIRMATION_REQUIRED"
    assert place(client, h, preview["confirmation_id"], budget_acknowledged=True).status_code == 200


def test_explicit_budget_is_hard_limit(client):
    from app.services import cart_service
    from app.database import SessionLocal
    from app.models import User
    from app.services.auth_service import user_from_token
    token = make_token(client, budget=5000)
    with SessionLocal() as s:
        user = user_from_token(s, token)
        cart_service.update_cart(s, user, dish_id="D0005", quantity=1, max_cart_total=350)  # 316 ok
    h = auth(token)
    r = client.post("/api/cart/items", json={"dish_id": "D0005", "quantity": 1}, headers=h)  # 602 > 350
    assert r.json()["error"]["code"] == "BUDGET_EXCEEDED"
    assert client.get("/api/cart", headers=h).json()["items"][0]["quantity"] == 1  # rolled back


def test_concurrent_place_creates_one_order(client):
    h = setup_cart(client)
    cid = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    results = []

    def go():
        results.append(place(client, h, cid).status_code)

    threads = [threading.Thread(target=go) for _ in range(5)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert results.count(200) == 1, results
    assert len(client.get("/api/orders", headers=h).json()["orders"]) == 1
