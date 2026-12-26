"""Coupons, free delivery and Twiggy One: offers only lower totals, only when opted in, and never bypass confirmation."""
from conftest import auth, make_token

DISH, PRICE, FEE = "D0005", 286, 30  # D0005 is a ₹286 veg dish at R001 (Bengaluru)


def cart_with(client, qty=1, budget=5000):
    h = auth(make_token(client, budget=budget))
    r = client.post("/api/cart/items", json={"dish_id": DISH, "quantity": qty}, headers=h)
    assert r.status_code == 200, r.text
    return h, r.json()


def test_plain_user_pays_documented_total(client):
    _, cart = cart_with(client)
    assert (cart["subtotal"], cart["delivery_fee"], cart["discount"], cart["total_amount"]) == (PRICE, FEE, 0, PRICE + FEE)
    assert cart["coupon"] is None and cart["is_member"] is False


def test_coupon_rules_and_discounted_order(client):
    h, _ = cart_with(client)
    low = client.post("/api/cart/coupon", json={"code": "twiggy75"}, headers=h)  # min order ₹399
    assert low.status_code == 422 and low.json()["error"]["code"] == "COUPON_NOT_APPLICABLE"
    assert client.post("/api/cart/coupon", json={"code": "NOPE"}, headers=h).json()["error"]["code"] == "COUPON_INVALID"

    client.patch(f"/api/cart/items/{DISH}", json={"quantity": 2}, headers=h)
    cart = client.post("/api/cart/coupon", json={"code": "TWIGGY75"}, headers=h).json()
    assert cart["discount"] == 75 and cart["total_amount"] == 2 * PRICE + FEE - 75 and cart["coupon"]["applied"]

    preview = client.post("/api/orders/preview", headers=h).json()
    assert preview["total_amount"] == 2 * PRICE + FEE - 75 and preview["discount"] == 75
    order = client.post("/api/orders/place", json={"confirmation_id": preview["confirmation_id"]}, headers=h).json()
    assert order["total_amount"] == 2 * PRICE + FEE - 75 and order["discount_amount"] == 75 and order["coupon_code"] == "TWIGGY75"
    assert client.get("/api/cart", headers=h).json()["coupon"] is None  # coupon is used up with the order


def test_coupon_change_voids_open_preview(client):
    h, _ = cart_with(client, qty=2)
    stale = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    client.post("/api/cart/coupon", json={"code": "TWIGGY75"}, headers=h)
    r = client.post("/api/orders/place", json={"confirmation_id": stale}, headers=h)
    assert r.status_code in (404, 409, 410), r.text  # the user never saw the new total


def test_coupon_stops_applying_when_cart_shrinks(client):
    h, _ = cart_with(client, qty=2)
    client.post("/api/cart/coupon", json={"code": "TWIGGY75"}, headers=h)
    cart = client.patch(f"/api/cart/items/{DISH}", json={"quantity": 1}, headers=h).json()
    assert cart["discount"] == 0 and cart["total_amount"] == PRICE + FEE and not cart["coupon"]["applied"]


def test_welcome_coupon_first_order_only(client):
    h, _ = cart_with(client)
    cart = client.post("/api/cart/coupon", json={"code": "WELCOME50"}, headers=h).json()
    assert cart["discount"] == 100  # 50% of 286 capped at 100
    preview = client.post("/api/orders/preview", headers=h).json()
    client.post("/api/orders/place", json={"confirmation_id": preview["confirmation_id"]}, headers=h)
    client.post("/api/cart/items", json={"dish_id": DISH, "quantity": 1}, headers=h)
    again = client.post("/api/cart/coupon", json={"code": "WELCOME50"}, headers=h)
    assert again.status_code == 422 and "first order" in again.json()["error"]["message"]


def test_membership_free_delivery_and_member_coupon(client):
    h, _ = cart_with(client)
    assert client.post("/api/cart/coupon", json={"code": "ONE20"}, headers=h).status_code == 422
    assert client.post("/api/membership/join", json={"plan": "yearly"}, headers=h).status_code == 422
    stale = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]

    status = client.post("/api/membership/join", json={"plan": "monthly"}, headers=h).json()
    assert status["active"] and status["plan"] == "monthly"
    cart = client.get("/api/cart", headers=h).json()
    assert cart["delivery_fee"] == 0 and cart["delivery_fee_waived_by"] == "Twiggy One" and cart["total_amount"] == PRICE
    assert client.post("/api/orders/place", json={"confirmation_id": stale}, headers=h).status_code in (404, 409, 410)

    cart = client.post("/api/cart/coupon", json={"code": "ONE20"}, headers=h).json()
    assert cart["discount"] == PRICE * 20 // 100 and cart["total_amount"] == PRICE - PRICE * 20 // 100
    assert client.get("/api/auth/me", headers=h).json()["is_member"] is True

    client.post("/api/membership/cancel", headers=h)
    cart = client.get("/api/cart", headers=h).json()
    assert cart["delivery_fee"] == FEE and cart["discount"] == 0 and cart["total_amount"] == PRICE + FEE


def test_offers_listing(client):
    h, _ = cart_with(client)
    offers = client.get("/api/offers", headers=h).json()["offers"]
    by_code = {o["code"]: o for o in offers}
    assert by_code["WELCOME50"]["eligible"] and not by_code["ONE20"]["eligible"] and not by_code["PARTY150"]["eligible"]
    assert offers[0]["eligible"]  # eligible offers first
