from app.services.delivery_service import eta_minutes
from conftest import auth, make_token


def test_search_respects_profile_and_filters(client):
    token = make_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    data = client.get("/api/restaurants", params={"max_price": 200, "min_spice_level": 3, "limit": 25},
                      headers=auth(token)).json()
    assert data["city"] == "Bengaluru" and data["restaurants"]
    for r in data["restaurants"]:
        assert r["city"] == "Bengaluru" and r["is_open"]
        for d in r["matching_dishes"]:
            assert d["veg_type"] == "veg" and "peanut" not in d["allergens"]
            assert d["price"] <= 200 and d["spice_level"] >= 3


def test_search_cannot_loosen_diet(client):
    token = make_token(client, diet="jain")
    data = client.get("/api/restaurants", params={"diet": "nonveg", "limit": 25}, headers=auth(token)).json()
    dishes = [d for r in data["restaurants"] for d in r["matching_dishes"]]
    assert dishes and all(d["veg_type"] == "veg" and d["jain_friendly"] for d in dishes)


def test_search_cuisine_rating_eta_and_closed(client):
    token = make_token(client, diet="nonveg", city="Bengaluru")
    data = client.get("/api/restaurants", params={"cuisine": "Chinese", "min_rating": 4.0, "max_eta_minutes": 40,
                                                  "limit": 25}, headers=auth(token)).json()
    for r in data["restaurants"]:
        assert r["cuisine"] == "Chinese" and r["rating"] >= 4.0
        assert all(d["eta_minutes"] <= 40 for d in r["matching_dishes"])
    ids = {r["restaurant_id"] for r in client.get("/api/restaurants", params={"limit": 25}, headers=auth(token)).json()["restaurants"]}
    assert "R013" not in ids  # closed Bengaluru restaurant


def test_query_matches_dish_names(client):
    token = make_token(client, diet="nonveg", city="Chennai")
    data = client.get("/api/restaurants", params={"q": "prawn curry"}, headers=auth(token)).json()
    assert data["restaurants"]
    assert all("Prawn Curry" in d["name"] for r in data["restaurants"] for d in r["matching_dishes"])


def test_eta_formula(db):
    from app.models import Restaurant
    r = db.get(Restaurant, "R001")
    user = type("U", (), {"latitude": 12.9716, "longitude": 77.5946})()
    # haversine ≈ 8.1 km × 1.2 / 20 km/h ≈ 29.2 → 30 min travel (ceil) + 10 prep
    assert eta_minutes(r, user, 10) == 40


def test_menu_marks_ineligible(client):
    token = make_token(client, diet="veg", allergens=["peanut"])
    safe = client.get("/api/restaurants/R001/menu", params={"include_ineligible": False}, headers=auth(token)).json()
    assert all(d["eligible"] for d in safe["dishes"]) and safe["hidden_ineligible_dishes"] > 0
    full = client.get("/api/restaurants/R001/menu", headers=auth(token)).json()
    by_id = {d["dish_id"]: d for d in full["dishes"]}
    assert by_id["D0002"]["eligible"] is False  # Chettinad Chicken
    assert by_id["D0010"]["eligible"] is False  # Lemon Rice (peanut)
    assert "description" not in str(full)  # untrusted text never exposed


def test_cart_add_set_remove_totals(client):
    token = make_token(client, diet="veg", budget=2000)
    h = auth(token)
    cart = client.post("/api/cart/items", json={"dish_id": "D0005", "quantity": 2}, headers=h).json()
    assert cart["subtotal"] == 572 and cart["delivery_fee"] == 30 and cart["total_amount"] == 602
    assert cart["eta_minutes"] is not None and cart["cart_version"] >= 1
    cart = client.patch("/api/cart/items/D0005", json={"quantity": 3}, headers=h).json()
    assert cart["items"][0]["quantity"] == 3
    cart = client.post("/api/cart/items", json={"dish_id": "D0006", "replace_dish_id": "D0005"}, headers=h).json()
    assert [i["dish_id"] for i in cart["items"]] == ["D0006"]
    cart = client.delete("/api/cart/items/D0006", headers=h).json()
    assert cart["items"] == [] and cart["total_amount"] == 0


def test_cart_rejections(client):
    h = auth(make_token(client, diet="veg", allergens=["peanut"]))
    def code(body):
        return client.post("/api/cart/items", json=body, headers=h).json()["error"]["code"]
    assert code({"dish_id": "D0002"}) == "DIET_VIOLATION"
    assert code({"dish_id": "D0010"}) == "ALLERGEN_CONFLICT"
    assert code({"dish_id": "D0301"}) == "RESTAURANT_CLOSED"  # R013 closed
    assert code({"dish_id": "D9999"}) == "DISH_NOT_FOUND"
    assert client.post("/api/cart/items", json={"dish_id": "D0005", "quantity": -1}, headers=h).status_code == 422
    assert code({"dish_id": "D0005", "quantity": 50}) == "INVALID_QUANTITY"
    client.post("/api/cart/items", json={"dish_id": "D0005"}, headers=h)
    assert code({"dish_id": "D0452"}) == "CART_RESTAURANT_CONFLICT"  # veg dish, different Bengaluru restaurant (R019)
    assert client.get("/api/cart", headers=h).json()["items"][0]["dish_id"] == "D0005"


def test_jain_and_eggetarian_rules(client):
    jain = auth(make_token(client, diet="jain"))
    assert client.post("/api/cart/items", json={"dish_id": "D0001"}, headers=jain).json()["error"]["code"] == "DIET_VIOLATION"
    assert client.post("/api/cart/items", json={"dish_id": "D0005"}, headers=jain).status_code == 200
    egg = auth(make_token(client, diet="eggetarian", city="Delhi"))
    assert client.post("/api/cart/items", json={"dish_id": "D0056"}, headers=egg).status_code == 200  # Egg Fried Rice
    assert client.post("/api/cart/items", json={"dish_id": "D0052"}, headers=egg).json()["error"]["code"] == "DIET_VIOLATION"


def test_city_directory_lists_every_restaurant(client):
    from conftest import auth, make_token
    h = auth(make_token(client, diet="jain", city="Bengaluru"))
    d = client.get("/api/restaurants/directory", headers=h).json()
    assert d["total"] == 20 and d["open"] == 18
    assert all(r["city"] == "Bengaluru" and 0 <= r["safe_dish_count"] <= r["dish_count"] for r in d["restaurants"])



def test_user_can_clear_order_restrictions_but_profile_stays(client, db):
    from conftest import auth, make_token
    from app.services import auth_service, cart_service
    token = make_token(client, diet="nonveg", allergens=["dairy"])
    h = auth(token)
    # Restrictions stated in chat are recorded the same way Genie's tools do it.
    cart_service.set_constraints(db, auth_service.user_from_token(db, token), diet="veg", avoid_allergens=["peanut"])
    c = client.get("/api/cart", headers=h).json()["constraints"]
    assert c["diet"] == "veg" and set(c["excluded_allergens"]) == {"dairy", "peanut"}
    c = client.delete("/api/cart/constraints", headers=h).json()["constraints"]
    assert c["diet"] == "nonveg" and c["excluded_allergens"] == ["dairy"]   # profile allergy still enforced


def test_restaurants_only_deliver_within_their_city(client):
    from conftest import auth, make_token
    h = auth(make_token(client, diet="nonveg", city="Pune"))
    r = client.post("/api/cart/items", json={"dish_id": "D0001", "quantity": 1}, headers=h)   # R001 is in Bengaluru
    assert r.status_code == 409 and r.json()["error"]["code"] == "OUT_OF_DELIVERY_AREA"
    menu = client.get("/api/restaurants/R001/menu", headers=h).json()
    assert menu["accepting_orders"] is False and "doesn't deliver to Pune" in menu["unavailable_reason"]
    assert not any(d["eligible"] for d in menu["dishes"])

    # A Bengaluru cart that later moves to Pune can't be previewed or placed.
    hb = auth(make_token(client, diet="nonveg", city="Bengaluru"))
    client.post("/api/cart/items", json={"dish_id": "D0001", "quantity": 1}, headers=hb)
    stale = client.post("/api/orders/preview", headers=hb).json()["confirmation_id"]
    client.patch("/api/profile", json={"city": "Pune", "address": "1 FC Road"}, headers=hb)
    cart = client.get("/api/cart", headers=hb).json()
    assert not cart["validation"]["ok"] and any("doesn't deliver to Pune" in p for p in cart["validation"]["problems"])
    assert client.post("/api/orders/preview", headers=hb).json()["error"]["code"] == "OUT_OF_DELIVERY_AREA"
    assert client.post("/api/orders/place", json={"confirmation_id": stale, "budget_acknowledged": True}, headers=hb).status_code in (404, 409, 410)


def test_search_understands_everyday_food_words(client):
    h = auth(make_token(client, diet="veg", allergens=["peanut"], city="Bengaluru"))
    names = lambda q: {d["name"] for r in client.get("/api/restaurants", params={"q": q, "max_price": 200}, headers=h).json()["restaurants"]
                       for d in r["matching_dishes"]}
    sweets = names("sweet")
    assert sweets and sweets == names("meetha") and any("Rasmalai" in n or "Gulab" in n for n in sweets)
    assert not any("Chikki" in n for n in sweets)          # peanut allergy still applies
    assert any("Rice" in n for n in names("chawal"))                 # restaurant names also match, as for any word
