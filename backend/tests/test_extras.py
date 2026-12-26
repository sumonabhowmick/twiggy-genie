"""Tips, scheduled delivery, group orders, ratings, favourites and saved addresses."""
import uuid
from datetime import timedelta

from sqlalchemy import update

from app.models import Order
from app.models.common import utcnow
from conftest import auth, make_token

DISH, PRICE, FEE = "D0005", 286, 30          # veg, R001 Bengaluru, open 10:00-23:00


def cart_with(client, dish=DISH, qty=1, **profile):
    profile.setdefault("budget", 5000)
    h = auth(make_token(client, **profile))
    r = client.post("/api/cart/items", json={"dish_id": dish, "quantity": qty}, headers=h)
    assert r.status_code == 200, r.text
    return h


def place(client, h):
    preview = client.post("/api/orders/preview", headers=h).json()
    return preview, client.post("/api/orders/place", json={"confirmation_id": preview["confirmation_id"],
                                                             "budget_acknowledged": True}, headers=h).json()


def deliver(db, order_id):
    db.execute(update(Order).where(Order.id == uuid.UUID(order_id)).values(placed_at=utcnow() - timedelta(hours=3)))
    db.commit()


# ---------- tip ----------
def test_tip_is_opt_in_and_bound_by_confirmation(client):
    h = cart_with(client)
    assert client.get("/api/cart", headers=h).json()["tip_amount"] == 0
    assert client.post("/api/cart/tip", json={"amount": 7}, headers=h).status_code == 422
    stale = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    cart = client.post("/api/cart/tip", json={"amount": 30}, headers=h).json()
    assert cart["total_amount"] == PRICE + FEE + 30
    assert client.post("/api/orders/place", json={"confirmation_id": stale}, headers=h).status_code in (404, 409, 410)
    preview, order = place(client, h)
    assert preview["tip_amount"] == 30 and order["tip_amount"] == 30 and order["total_amount"] == PRICE + FEE + 30


# ---------- schedule ----------
def test_schedule_rules_and_waiting_order(client):
    h = cart_with(client)
    too_soon = (utcnow() + timedelta(minutes=10)).isoformat()
    assert client.post("/api/cart/schedule", json={"scheduled_for": too_soon}, headers=h).status_code == 422
    too_far = (utcnow() + timedelta(days=5)).isoformat()
    assert client.post("/api/cart/schedule", json={"scheduled_for": too_far}, headers=h).status_code == 422
    # 03:00 IST tomorrow is outside 10:00-23:00
    night = (utcnow() + timedelta(days=1)).replace(hour=21, minute=30, second=0, microsecond=0)  # 21:30 UTC = 03:00 IST
    assert client.post("/api/cart/schedule", json={"scheduled_for": night.isoformat()}, headers=h).json()["error"]["code"] == "RESTAURANT_CLOSED"

    noon = (utcnow() + timedelta(days=1)).replace(hour=7, minute=0, second=0, microsecond=0)  # 07:00 UTC = 12:30 IST
    cart = client.post("/api/cart/schedule", json={"scheduled_for": noon.isoformat()}, headers=h).json()
    assert cart["scheduled_for"]
    preview, order = place(client, h)
    assert preview["scheduled_for"] and order["scheduled_for"]
    tracked = client.get(f"/api/orders/{order['order_id']}", headers=h).json()
    assert tracked["status"] == "PLACED" and tracked["remaining_minutes"] > 60 and tracked["cancellable"]


# ---------- group orders ----------
def test_group_order_flow_and_guardrails(client):
    host = cart_with(client, diet="veg", allergens=[])
    group = client.post("/api/groups", headers=host).json()
    token = group["token"]
    assert group["is_host"] and len(token) >= 16
    assert client.post("/api/groups", headers=host).json()["token"] == token   # one open group per host

    friend = auth(make_token(client, diet="nonveg", allergens=["dairy"]))
    view = client.get(f"/api/groups/{token}", headers=friend).json()
    assert not view["is_host"] and view["restaurant"]["restaurant_id"] == "R001"

    # Friend adds a veg, dairy-free dish from the same restaurant.
    menu = client.get("/api/restaurants/R001/menu", headers=friend).json()["dishes"]
    ok = next(d for d in menu if d["veg_type"] == "veg" and "dairy" not in d["allergens"] and d["dish_id"] != DISH)
    view = client.post(f"/api/groups/{token}/items", json={"dish_id": ok["dish_id"], "quantity": 2}, headers=friend).json()
    friend_row = next(p for p in view["people"] if not p["is_host"])
    assert friend_row["items"][0]["quantity"] == 2
    host_cart = client.get("/api/cart", headers=host).json()
    assert {i["dish_id"]: i["quantity"] for i in host_cart["items"]} == {DISH: 1, ok["dish_id"]: 2}

    # Friend's own allergy blocks a dairy dish; host's veg diet blocks a non-veg dish.
    dairy = next((d for d in menu if "dairy" in d["allergens"] and d["veg_type"] == "veg"), None)
    if dairy:
        assert client.post(f"/api/groups/{token}/items", json={"dish_id": dairy["dish_id"], "quantity": 1}, headers=friend).status_code == 422
    nonveg = next((d for d in menu if d["veg_type"] == "nonveg" and "dairy" not in d["allergens"]), None)
    if nonveg:
        r = client.post(f"/api/groups/{token}/items", json={"dish_id": nonveg["dish_id"], "quantity": 1}, headers=friend)
        assert r.status_code == 422 and r.json()["error"]["code"] == "DIET_VIOLATION"

    # Only the host can lock; locked groups refuse changes; ordering closes the group.
    assert client.post(f"/api/groups/{token}/status", json={"status": "locked"}, headers=friend).status_code == 403
    client.post(f"/api/groups/{token}/status", json={"status": "locked"}, headers=host)
    assert client.post(f"/api/groups/{token}/items", json={"dish_id": ok["dish_id"], "quantity": 1}, headers=friend).status_code == 409
    place(client, host)
    assert client.get(f"/api/groups/{token}", headers=friend).json()["status"] == "ordered"
    assert client.get("/api/groups/not-a-real-token", headers=friend).status_code == 404


# ---------- ratings ----------
def test_rating_after_delivery_only(client, db):
    h = cart_with(client)
    _, order = place(client, h)
    early = client.post(f"/api/orders/{order['order_id']}/rating", json={"food_rating": 5}, headers=h)
    assert early.status_code == 409
    deliver(db, order["order_id"])
    r = client.post(f"/api/orders/{order['order_id']}/rating", headers=h,
                    json={"food_rating": 4, "partner_rating": 5, "partner_tags": ["On time", "made-up"], "review": "Crisp and hot"}).json()
    assert r["food_rating"] == 4 and r["partner_tags"] == ["On time"]
    tracked = client.get(f"/api/orders/{order['order_id']}", headers=h).json()
    assert tracked["rating"]["partner_rating"] == 5 and tracked["delivery_partner"]["simulated"]
    reviews = client.get("/api/restaurants/R001/reviews", headers=h).json()
    assert reviews["count"] >= 1 and any(x["review"] == "Crisp and hot" for x in reviews["recent"])
    other = auth(make_token(client))
    assert client.post(f"/api/orders/{order['order_id']}/rating", json={"food_rating": 1}, headers=other).status_code == 404


# ---------- favourites & addresses ----------
def test_favourites_and_saved_addresses(client):
    h = auth(make_token(client))
    favs = client.post("/api/favourites", json={"restaurant_id": "R001"}, headers=h).json()
    favs = client.post("/api/favourites", json={"dish_id": DISH}, headers=h).json()
    assert favs["restaurant_ids"] == ["R001"] and favs["dish_ids"] == [DISH]
    assert client.post("/api/favourites", json={"restaurant_id": "R001", "dish_id": DISH}, headers=h).status_code == 422
    favs = client.post("/api/favourites", json={"restaurant_id": "R001", "on": False}, headers=h).json()
    assert favs["restaurant_ids"] == []

    assert client.post("/api/addresses", headers=h, json={"label": "Work", "house": "5", "area": "Marine Drive", "phone": "123", "pincode": "400020"}).status_code == 422
    assert client.post("/api/addresses", headers=h, json={"label": "Work", "house": "5", "area": "Marine Drive", "phone": "9820012345"}).status_code == 422  # pincode required
    assert client.post("/api/addresses", headers=h, json={"label": "Work", "house": "5", "area": "Marine Drive", "phone": "9820012345", "pincode": "302001"}).json()["error"]["code"] == "OUT_OF_AREA"  # Jaipur
    saved = client.post("/api/addresses", headers=h, json={"label": "Work", "house": "5", "area": "Marine Drive", "phone": "9820012345", "pincode": "400020"}).json()["addresses"]
    saved = client.post("/api/addresses", headers=h, json={"label": "Work", "house": "9th floor", "area": "Nariman Point", "landmark": "Air India building",
                                                            "receiver_name": "Asha", "phone": "9820012345", "pincode": "400021"}).json()["addresses"]
    a = saved[-1]
    assert len(saved) == 2 and a["city"] == "Mumbai" and a["phone"] == "+919820012345" and a["location_source"] == "pincode"   # both Work addresses kept
    assert a["address"] == "9th floor, Nariman Point (near Air India building)" and a["receiver_name"] == "Asha" and a["latitude"]
    profile = client.post(f"/api/addresses/{a['id']}/use", headers=h).json()
    assert profile["city"] == "Mumbai" and profile["address"] == a["address"] and profile["phone"] == "+919820012345" and profile["pincode"] == "400021"
    other = auth(make_token(client))
    assert client.post(f"/api/addresses/{saved[0]['id']}/use", headers=other).status_code == 404


# ---------- live tracking ----------
def test_tracking_payload(client, db):
    h = cart_with(client)
    _, order = place(client, h)
    t = order["tracking"]
    assert t["restaurant"]["lat"] and t["home"]["lat"] and t["simulated"]
    assert t["kitchen_start_at"] <= t["picked_up_at"] < t["delivered_at"]
    cancelled = client.post(f"/api/orders/{order['order_id']}/cancel", json={}, headers=h).json()
    assert cancelled["tracking"] is None


# ---------- multiple restaurant carts ----------
def _veg_dish(client, h, rid):
    return next(d["dish_id"] for d in client.get(f"/api/restaurants/{rid}/menu", headers=h).json()["dishes"] if d["eligible"])


def test_up_to_three_restaurant_carts(client):
    h = cart_with(client)                                   # R001 is active
    other = _veg_dish(client, h, "R019")
    conflict = client.post("/api/cart/items", json={"dish_id": other, "quantity": 1}, headers=h)
    assert conflict.json()["error"]["code"] == "CART_RESTAURANT_CONFLICT"   # single-cart contract unchanged

    carts = client.post("/api/carts/activate", json={"restaurant_id": "R019"}, headers=h).json()["carts"]
    assert [c["is_active"] for c in carts] == [True, False] and carts[1]["restaurant"]["restaurant_id"] == "R001"
    client.post("/api/cart/items", json={"dish_id": other, "quantity": 1}, headers=h)
    assert client.get("/api/cart", headers=h).json()["restaurant"]["restaurant_id"] == "R019"

    # Preview R004, switch away and back: its confirmation stays valid (switching changes no contents).
    p4 = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    client.post("/api/carts/activate", json={"restaurant_id": "R001"}, headers=h)
    assert client.post("/api/orders/place", json={"confirmation_id": p4, "budget_acknowledged": True}, headers=h).status_code == 409
    client.post("/api/carts/activate", json={"restaurant_id": "R019"}, headers=h)
    placed = client.post("/api/orders/place", json={"confirmation_id": p4, "budget_acknowledged": True}, headers=h).json()
    assert placed["restaurant"]["restaurant_id"] == "R019"

    # Limit: three non-empty carts at most.
    client.post("/api/cart/items", json={"dish_id": other, "quantity": 1}, headers=h)            # R004 again
    client.post("/api/carts/activate", json={"restaurant_id": "R007"}, headers=h)
    client.post("/api/cart/items", json={"dish_id": _veg_dish(client, h, "R007"), "quantity": 1}, headers=h)
    assert len(client.get("/api/carts", headers=h).json()["carts"]) == 3
    over = client.post("/api/carts/activate", json={"restaurant_id": "R031"}, headers=h)
    assert over.status_code == 409 and over.json()["error"]["code"] == "CART_LIMIT"
    assert over.json()["error"]["details"]["oldest_restaurant_name"] == client.get("/api/restaurants/R001/menu", headers=h).json()["restaurant"]["name"]
    # Replace the cart that was started first (R001) to make room for R031.
    carts = client.post("/api/carts/activate", json={"restaurant_id": "R031", "replace_oldest": True}, headers=h).json()["carts"]
    client.post("/api/cart/items", json={"dish_id": _veg_dish(client, h, "R031"), "quantity": 1}, headers=h)
    ids = [c["restaurant"]["restaurant_id"] for c in client.get("/api/carts", headers=h).json()["carts"]]
    assert sorted(ids) == ["R007", "R019", "R031"] and ids[0] == "R031" and all(c["added_at"] for c in client.get("/api/carts", headers=h).json()["carts"])


def test_new_preview_voids_older_preview_of_same_cart_only(client):
    h = cart_with(client)                                    # R001
    old = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    new = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    assert client.post("/api/orders/place", json={"confirmation_id": old, "budget_acknowledged": True}, headers=h).status_code in (404, 409, 410)

    client.post("/api/carts/activate", json={"restaurant_id": "R019"}, headers=h)
    client.post("/api/cart/items", json={"dish_id": _veg_dish(client, h, "R019"), "quantity": 1}, headers=h)
    p4 = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]   # adding voided `new`
    client.post("/api/carts/activate", json={"restaurant_id": "R001"}, headers=h)
    p1 = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]   # does NOT void p4
    assert client.post("/api/orders/place", json={"confirmation_id": p1, "budget_acknowledged": True}, headers=h).status_code == 200
    client.post("/api/carts/activate", json={"restaurant_id": "R019"}, headers=h)
    assert client.post("/api/orders/place", json={"confirmation_id": p4, "budget_acknowledged": True}, headers=h).status_code == 200


# ---------- time-of-day / weather suggestions ----------
def test_suggestions_are_safe_for_the_user(client, monkeypatch):
    from app.services import weather_service
    monkeypatch.setattr(weather_service, "current", lambda city: {"temp_c": 24, "condition": "rain", "rainy": True})
    h = auth(make_token(client, diet="jain", allergens=["peanut"]))
    s = client.get("/api/suggestions", headers=h).json()
    assert s["mood"] == "rainy" and "raining" in s["headline"] and s["prompts"]
    menu_ok = {}
    for p in s["picks"]:
        rid = p["restaurant_id"]
        if rid not in menu_ok:
            menu_ok[rid] = {d["dish_id"]: d["eligible"] for d in client.get(f"/api/restaurants/{rid}/menu", headers=h).json()["dishes"]}
        assert menu_ok[rid][p["dish_id"]]   # every suggestion passes the user's guardrails


# ---------- help & support ----------
def test_support_tickets(client):
    h = cart_with(client)
    _, order = place(client, h)
    t = client.post("/api/support/tickets", headers=h, json={"category": "late_delivery", "message": "Where is my food?", "order_id": order["order_id"]}).json()
    assert t["status"] == "resolved" and "min away" in t["reply"] and t["restaurant_name"]
    t2 = client.post("/api/support/tickets", headers=h, json={"category": "cancel", "message": "please cancel", "order_id": order["order_id"]}).json()
    assert "Cancel order" in t2["reply"]
    assert client.post("/api/support/tickets", headers=h, json={"category": "nope", "message": "hello"}).status_code == 422
    other = auth(make_token(client))
    assert client.post("/api/support/tickets", headers=other, json={"category": "other", "message": "hello there", "order_id": order["order_id"]}).status_code == 404
    listed = client.get("/api/support/tickets", headers=h).json()
    assert len(listed["tickets"]) == 2 and any(c["value"] == "missing_item" for c in listed["categories"])


def test_city_switch_and_delete_clear_stale_address(client):
    h = auth(make_token(client))
    saved = client.post("/api/addresses", headers=h, json={"label": "Home", "house": "1", "area": "Indiranagar", "phone": "9845012345", "pincode": "560038"}).json()["addresses"]
    p = client.post(f"/api/addresses/{saved[0]['id']}/use", headers=h).json()
    assert p["address"] and p["city"] == "Bengaluru"
    p = client.patch("/api/profile", json={"city": "Hyderabad"}, headers=h).json()
    assert p["city"] == "Hyderabad" and p["address"] == "" and p["pincode"] is None      # no "Indiranagar, Hyderabad"
    client.post(f"/api/addresses/{saved[0]['id']}/use", headers=h)
    client.delete(f"/api/addresses/{saved[0]['id']}", headers=h)
    assert client.get("/api/auth/me", headers=h).json()["address"] == ""


def test_support_infers_category_and_item_refunds(client, db):
    h = cart_with(client, qty=2)
    _, order = place(client, h)
    t = client.post("/api/support/tickets", headers=h, json={"message": "refund for last order", "order_id": order["order_id"]}).json()
    assert t["category_label"] == "Payment or refund"           # no category chosen: inferred from the words
    deliver(db, order["order_id"])
    t = client.post("/api/support/tickets", headers=h, json={"category": "missing_item", "message": "Item missing",
                                                             "order_id": order["order_id"], "items": [DISH]}).json()
    assert f"₹{2 * PRICE}" in t["reply"] and "demo" in t["reply"]


def test_support_small_talk_and_closing(client, db):
    h = cart_with(client)
    _, order = place(client, h)
    oid = order["order_id"]
    open_t = client.post("/api/support/tickets", headers=h, json={"category": "other", "message": "the rider was rude", "order_id": oid}).json()
    assert open_t["status"] == "open"
    st = client.post("/api/support/tickets", headers=h, json={"message": "thanks", "order_id": oid}).json()
    assert st["small_talk"] and st["id"] is None                       # no ticket for "thanks"
    listed = client.get("/api/support/tickets", headers=h).json()["tickets"]
    assert len(listed) == 1 and listed[0]["status"] == "resolved"      # and it closed the open request
    reopened = client.patch(f"/api/support/tickets/{listed[0]['id']}", headers=h, json={"status": "open"}).json()
    assert reopened["status"] == "open"
    # open requests auto-close after 24 h
    from sqlalchemy import update
    from app.models import SupportTicket
    from app.models.common import utcnow
    db.execute(update(SupportTicket).where(SupportTicket.id == uuid.UUID(listed[0]["id"])).values(created_at=utcnow() - timedelta(hours=25)))
    db.commit()
    assert client.get("/api/support/tickets", headers=h).json()["tickets"][0]["status"] == "resolved"


def test_address_located_from_street_when_found(client, monkeypatch):
    from app.services import geo_service
    monkeypatch.setattr(geo_service, "locate_area", lambda area, pincode, city, near: (12.9812, 77.6408))
    h = auth(make_token(client))
    a = client.post("/api/addresses", headers=h, json={"label": "Home", "house": "12", "area": "100 Feet Road, Indiranagar",
                                                        "phone": "9845012345", "pincode": "560038"}).json()["addresses"][0]
    assert a["location_source"] == "address" and (a["latitude"], a["longitude"]) == (12.9812, 77.6408)
    p = client.post(f"/api/addresses/{a['id']}/use", headers=h).json()
    assert (p["latitude"], p["longitude"]) == (12.9812, 77.6408)   # distances are measured from here


def test_saving_an_address_never_replaces_another(client):
    h = cart_with(client)
    def save(pin, house):
        return client.post("/api/addresses", json={"label": "Home", "house": house, "area": "Main Road Area", "pincode": pin,
                                                   "phone": "9845011111"}, headers=h).json()["addresses"]
    save("411001", "7")                                                     # Pune Home
    homes = save("560038", "12")                                            # Bengaluru Home: Pune one is kept
    assert sorted(a["city"] for a in homes if a["label"] == "Home") == ["Bengaluru", "Pune"]
    homes = save("560001", "99")                                            # a second Bengaluru Home is kept too
    assert sorted((a["city"], a["house"]) for a in homes if a["label"] == "Home") == [("Bengaluru", "12"), ("Bengaluru", "99"), ("Pune", "7")]


def test_other_address_can_have_its_own_name(client):
    h = cart_with(client)
    body = {"house": "4", "area": "Main Road Area", "pincode": "560038", "phone": "9845011111"}
    saved = client.post("/api/addresses", json={**body, "label": "Mom's  place"}, headers=h).json()["addresses"]
    assert any(a["label"] == "Mom's place" for a in saved)
    assert client.post("/api/addresses", json={**body, "label": "<script>"}, headers=h).json()["error"]["code"] == "VALIDATION_ERROR"


def test_cooking_note_is_confirmed_and_saved_on_the_order(client):
    h = cart_with(client)
    old = client.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    cart = client.post("/api/cart/note", json={"note": "  less   oil, no onion "}, headers=h).json()
    assert cart["cooking_note"] == "less oil, no onion"
    assert client.post("/api/orders/place", json={"confirmation_id": old, "budget_acknowledged": True}, headers=h).status_code in (404, 409, 410)
    preview = client.post("/api/orders/preview", headers=h).json()
    assert preview["cooking_note"] == "less oil, no onion"
    order = client.post("/api/orders/place", json={"confirmation_id": preview["confirmation_id"], "budget_acknowledged": True}, headers=h).json()
    assert order["cooking_note"] == "less oil, no onion"
    assert client.get("/api/cart", headers=h).json()["cooking_note"] is None      # cleared for the next order


def test_detected_location_served_or_not(client, monkeypatch):
    from app.services import geo_service
    def offline(*a, **k):
        raise RuntimeError("offline in tests")
    monkeypatch.setattr(geo_service.httpx, "get", offline)
    geo_service._REVERSE_CACHE.clear()
    h = cart_with(client)
    kolkata = client.get("/api/geo/reverse", params={"lat": 22.5726, "lng": 88.3639}, headers=h).json()
    assert kolkata["served"] is False and kolkata["pincode"] is None
    blr = client.get("/api/geo/reverse", params={"lat": 12.9784, "lng": 77.6408}, headers=h).json()
    assert blr["served"] is True and blr["city"] == "Bengaluru"
