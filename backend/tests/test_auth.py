import uuid
from datetime import datetime, timedelta, timezone

import jwt

from app.config import get_settings
from conftest import auth, make_token


def signup(client, email=None, **overrides):
    body = {"name": "Asha", "email": email or f"asha-{uuid.uuid4().hex[:8]}@example.com", "password": "s3cret-pass",
            "city": "Bengaluru", "address": "12 MG Road", "diet": "veg", "allergens": ["peanuts"],
            "default_budget": 600, **overrides}
    return client.post("/api/auth/signup", json=body), body


def test_signup_login_me(client):
    response, body = signup(client)
    assert response.status_code == 201
    assert response.json()["user"]["allergens"] == ["peanut"]  # normalized
    assert "password_hash" not in response.text
    login = client.post("/api/auth/login", json={"email": body["email"], "password": body["password"]})
    assert login.status_code == 200
    me = client.get("/api/auth/me", headers=auth(login.json()["access_token"]))
    assert me.json()["email"] == body["email"]


def test_wrong_password_and_duplicate_email(client):
    response, body = signup(client)
    bad = client.post("/api/auth/login", json={"email": body["email"], "password": "wrong-password"})
    assert bad.status_code == 401 and bad.json()["error"]["code"] == "INVALID_CREDENTIALS"
    dup, _ = signup(client, email=body["email"])
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "EMAIL_TAKEN"


def test_invalid_and_expired_token(client):
    assert client.get("/api/auth/me", headers=auth("garbage")).status_code == 401
    assert client.get("/api/auth/me").status_code == 401
    s = get_settings()
    expired = jwt.encode({"sub": str(uuid.uuid4()), "iss": "twiggy-genie", "aud": "twiggy-api",
                          "iat": datetime.now(timezone.utc) - timedelta(hours=3),
                          "exp": datetime.now(timezone.utc) - timedelta(hours=1)}, s.jwt_secret_key, algorithm="HS256")
    assert client.get("/api/auth/me", headers=auth(expired)).status_code == 401
    forged = jwt.encode({"sub": str(uuid.uuid4()), "iss": "twiggy-genie", "aud": "twiggy-api",
                         "iat": datetime.now(timezone.utc), "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                        "x" * 40, algorithm="HS256")
    assert client.get("/api/auth/me", headers=auth(forged)).status_code == 401


def test_eval_token_creates_fresh_users(client):
    t1 = make_token(client, diet="jain", allergens=["gluten"], city="Delhi", budget=700)
    t2 = make_token(client, diet="jain", allergens=["gluten"], city="Delhi", budget=700)
    p1, p2 = client.get("/api/profile", headers=auth(t1)).json(), client.get("/api/profile", headers=auth(t2)).json()
    assert p1["id"] != p2["id"]
    assert p1["diet"] == "jain" and p1["allergens"] == ["gluten"] and p1["city"] == "Delhi"
    assert p1["default_budget"] == 700 and p1["is_eval_user"] is True


def test_eval_token_validation(client):
    assert client.post("/api/eval/token", json={"diet": "carnivore", "city": "Delhi"}).status_code == 422
    assert client.post("/api/eval/token", json={"diet": "veg", "city": "Atlantis"}).status_code == 422
    ok = client.post("/api/eval/token", json={"diet": "eggetarian", "allergens": [], "city": "bangalore", "budget": 500})
    assert ok.status_code == 200


def test_cross_user_isolation(client):
    t1, t2 = make_token(client), make_token(client)
    client.post("/api/cart/items", json={"dish_id": "D0005", "quantity": 1}, headers=auth(t1))
    assert client.get("/api/cart", headers=auth(t2)).json()["items"] == []
    preview = client.post("/api/orders/preview", headers=auth(t1)).json()
    stolen = client.post("/api/orders/place", json={"confirmation_id": preview["confirmation_id"]}, headers=auth(t2))
    assert stolen.status_code == 404 and stolen.json()["error"]["code"] == "CONFIRMATION_INVALID"
    order = client.post("/api/orders/place", json={"confirmation_id": preview["confirmation_id"]}, headers=auth(t1)).json()
    assert client.get(f"/api/orders/{order['order_id']}", headers=auth(t2)).status_code == 404
    assert client.post(f"/api/orders/{order['order_id']}/cancel", headers=auth(t2)).status_code == 404


def test_minimal_signup_then_address_required_to_order(client):
    email = f"min-{uuid.uuid4().hex[:8]}@example.com"
    response = client.post("/api/auth/signup", json={"name": "Min", "email": email, "password": "s3cret-pass"})
    assert response.status_code == 201
    user = response.json()["user"]
    assert user["city"] == "Bengaluru" and user["address"] == "" and user["diet"] == "nonveg" and user["allergens"] == []
    headers = auth(response.json()["access_token"])
    menu = client.get("/api/restaurants/R001/menu", headers=headers).json()
    dish = next(d for d in menu["dishes"] if d["eligible"])
    assert client.post("/api/cart/items", json={"dish_id": dish["dish_id"], "quantity": 1}, headers=headers).status_code == 200
    blocked = client.post("/api/orders/preview", headers=headers)
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "ADDRESS_REQUIRED"
    assert client.patch("/api/profile", json={"address": "12 MG Road"}, headers=headers).status_code == 200
    assert client.post("/api/orders/preview", headers=headers).status_code == 200


def test_phone_number_validation_and_order_snapshot(client):
    email = f"ph-{uuid.uuid4().hex[:8]}@example.com"
    bad = client.post("/api/auth/signup", json={"name": "P", "email": email, "password": "s3cret-pass", "phone": "12345"})
    assert bad.status_code == 422
    r = client.post("/api/auth/signup", json={"name": "P", "email": email, "password": "s3cret-pass", "phone": "098765 43210",
                                              "address": "1 Test Road"})
    assert r.status_code == 201 and r.json()["user"]["phone"] == "+919876543210"
    h = auth(r.json()["access_token"])
    assert client.patch("/api/profile", json={"phone": "+91 91234 56789"}, headers=h).json()["phone"] == "+919123456789"
    client.post("/api/cart/items", json={"dish_id": "D0005", "quantity": 1}, headers=h)
    preview = client.post("/api/orders/preview", headers=h).json()
    assert preview["contact_phone"] == "+919123456789"
    order = client.post("/api/orders/place", json={"confirmation_id": preview["confirmation_id"], "budget_acknowledged": True}, headers=h).json()
    assert order["contact_phone"] == "+919123456789"


def test_current_location_and_pincode(client):
    r = client.post("/api/auth/signup", json={"name": "L", "email": f"loc-{uuid.uuid4().hex[:8]}@example.com", "password": "s3cret-pass"})
    h = auth(r.json()["access_token"])
    # Indiranagar, Bengaluru: exact coordinates are kept and the city is detected from them
    p = client.patch("/api/profile", json={"latitude": 12.9784, "longitude": 77.6408, "address": "100ft Road", "pincode": "560038"}, headers=h).json()
    assert (p["latitude"], p["longitude"], p["city"], p["pincode"], p["location_precise"]) == (12.9784, 77.6408, "Bengaluru", "560038", True)
    # A Powai (Mumbai) location switches the city automatically; a Bengaluru pincode then no longer fits
    bad = client.patch("/api/profile", json={"latitude": 19.1176, "longitude": 72.9060, "pincode": "560038"}, headers=h)
    assert bad.status_code == 422 and "isn't a Mumbai pincode" in bad.json()["error"]["message"]
    ok = client.patch("/api/profile", json={"latitude": 19.1176, "longitude": 72.9060, "pincode": "400076"}, headers=h).json()
    assert ok["city"] == "Mumbai"
    # Outside every served city
    far = client.patch("/api/profile", json={"latitude": 26.9124, "longitude": 75.7873}, headers=h)   # Jaipur
    assert far.status_code == 422 and far.json()["error"]["code"] == "OUT_OF_AREA"
    assert client.patch("/api/profile", json={"pincode": "12345"}, headers=h).status_code == 422
    # Distances now come from the exact location, not the city centre
    near = client.get("/api/restaurants?limit=25", headers=h).json()["restaurants"]
    assert near and all(r["city"] == "Mumbai" for r in near)


def test_saved_address_keeps_location_and_pincode(client):
    r = client.post("/api/auth/signup", json={"name": "S", "email": f"sav-{uuid.uuid4().hex[:8]}@example.com", "password": "s3cret-pass"})
    h = auth(r.json()["access_token"])
    saved = client.post("/api/addresses", headers=h, json={"label": "Home", "house": "12", "area": "HSR Layout Sector 2", "phone": "9845012345",
                                                            "pincode": "560102", "latitude": 12.9116, "longitude": 77.6474}).json()["addresses"]
    assert saved[0]["pincode"] == "560102" and saved[0]["latitude"] == 12.9116 and saved[0]["location_source"] == "gps"
    p = client.post(f"/api/addresses/{saved[0]['id']}/use", headers=h).json()
    assert p["pincode"] == "560102" and p["latitude"] == 12.9116 and p["location_precise"]


def test_signup_requires_email_code(client, monkeypatch):
    from app.security import rate_limit
    rate_limit._hits.clear()   # many auth calls in one test; the limiter itself is tested elsewhere
    monkeypatch.setattr(get_settings(), "email_verification", True)
    email = f"ver-{uuid.uuid4().hex[:8]}@example.com"
    body = {"name": "V", "email": email, "password": "s3cret-pass"}
    assert client.post("/api/auth/signup", json=body).json()["error"]["code"] == "OTP_INVALID"     # no code
    sent = client.post("/api/auth/signup/code", json={"email": email}).json()
    code = sent["demo_code"]                                                                          # demo mode (no SMTP)
    assert sent["demo"] and len(code) == 6 and email not in sent["message"]                           # address masked
    wrong = "000000" if code != "000000" else "111111"
    assert client.post("/api/auth/signup", json={**body, "email_code": wrong}).status_code == 401
    ok = client.post("/api/auth/signup", json={**body, "email_code": code})
    assert ok.status_code == 201 and ok.json()["user"]["email"] == email
    assert client.post("/api/auth/signup/code", json={"email": email}).json()["error"]["code"] == "EMAIL_TAKEN"


def test_login_needs_password_and_email_code(client, db, monkeypatch):
    from app.security import rate_limit
    rate_limit._hits.clear()   # many auth calls in one test; the limiter itself is tested elsewhere
    email = f"2fa-{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"name": "T", "email": email, "password": "s3cret-pass"})   # verification off here
    monkeypatch.setattr(get_settings(), "email_verification", True)
    assert client.post("/api/auth/login", json={"email": email, "password": "wrong-pass"}).status_code == 401
    step1 = client.post("/api/auth/login", json={"email": email, "password": "s3cret-pass"}).json()
    assert step1["otp_required"] and "access_token" not in step1                                     # password alone: no token
    cid, code = step1["challenge_id"], step1["demo_code"]
    wrong = "000000" if code != "000000" else "111111"
    bad = client.post("/api/auth/login/verify", json={"challenge_id": cid, "code": wrong})
    assert bad.status_code == 401 and "tries left" in bad.json()["error"]["message"]
    assert client.post("/api/auth/login/verify", json={"challenge_id": str(uuid.uuid4()), "code": code}).status_code == 401
    ok = client.post("/api/auth/login/verify", json={"challenge_id": cid, "code": code})
    assert ok.status_code == 200 and client.get("/api/auth/me", headers=auth(ok.json()["access_token"])).json()["email"] == email
    assert client.post("/api/auth/login/verify", json={"challenge_id": cid, "code": code}).status_code == 401   # single use
    # a new login voids the older code; expired codes are refused
    old = client.post("/api/auth/login", json={"email": email, "password": "s3cret-pass"}).json()
    new = client.post("/api/auth/login", json={"email": email, "password": "s3cret-pass"}).json()
    assert client.post("/api/auth/login/verify", json={"challenge_id": old["challenge_id"], "code": old["demo_code"]}).status_code == 401
    from sqlalchemy import update
    from app.models import LoginOtp
    from app.models.common import utcnow
    db.execute(update(LoginOtp).where(LoginOtp.consumed_at.is_(None)).values(expires_at=utcnow() - timedelta(seconds=1)))
    db.commit()
    r = client.post("/api/auth/login/verify", json={"challenge_id": new["challenge_id"], "code": new["demo_code"]})
    assert r.json()["error"]["code"] == "OTP_EXPIRED"


def test_untouched_default_budget_never_warns(client):
    email = f"bud-{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/signup", json={"name": "B", "email": email, "password": "s3cret-pass", "address": "12 MG Road"})
    h = auth(r.json()["access_token"]); assert r.json()["user"]["budget_set"] is False
    dish = next(d for d in client.get("/api/restaurants/R001/menu", headers=h).json()["dishes"] if d["eligible"] and d["price"] >= 250)
    cart = client.post("/api/cart/items", json={"dish_id": dish["dish_id"], "quantity": 2}, headers=h).json()   # > ₹500
    assert not any("default budget" in w for w in cart["budget_warnings"])
    preview = client.post("/api/orders/preview", headers=h).json()
    assert preview["exceeds_default_budget"] is False
    assert client.post("/api/orders/place", json={"confirmation_id": preview["confirmation_id"]}, headers=h).status_code == 200
    # once the user picks a budget, the check applies
    assert client.patch("/api/profile", json={"default_budget": 300}, headers=h).json()["budget_set"] is True
    client.post("/api/cart/items", json={"dish_id": dish["dish_id"], "quantity": 2}, headers=h)
    assert client.post("/api/orders/preview", headers=h).json()["exceeds_default_budget"] is True


def test_delete_own_chat_only(client, db):
    from app.models import Conversation, ChatMessage
    me = client.post("/api/auth/signup", json={"name": "C", "email": f"chat-{uuid.uuid4().hex[:8]}@example.com", "password": "s3cret-pass"}).json()
    other = client.post("/api/auth/signup", json={"name": "D", "email": f"chat-{uuid.uuid4().hex[:8]}@example.com", "password": "s3cret-pass"}).json()
    conv = Conversation(user_id=uuid.UUID(me["user"]["id"]), title="dosa please")
    db.add(conv); db.flush(); db.add(ChatMessage(conversation_id=conv.id, role="user", content="dosa please", meta={})); db.commit()
    url = f"/api/conversations/{conv.id}"
    assert client.delete(url, headers=auth(other["access_token"])).status_code == 404        # not yours
    assert client.delete(url, headers=auth(me["access_token"])).json()["ok"] is True
    assert client.get(url, headers=auth(me["access_token"])).status_code == 404
    assert all(c["id"] != str(conv.id) for c in client.get("/api/conversations", headers=auth(me["access_token"])).json()["conversations"])


def test_demo_account_code_is_shown_on_screen(client, monkeypatch):
    from app.security import rate_limit
    rate_limit._hits.clear()
    s = get_settings()
    monkeypatch.setattr(s, "email_verification", True)
    monkeypatch.setattr(s, "smtp_host", "smtp.example.invalid")   # even with a mail server configured
    monkeypatch.setattr(s, "smtp_from", "noreply@example.invalid")
    step = client.post("/api/auth/login", json={"email": s.demo_email, "password": s.demo_password}).json()
    assert step["otp_required"] and len(step["demo_code"]) == 6
    ok = client.post("/api/auth/login/verify", json={"challenge_id": step["challenge_id"], "code": step["demo_code"]}).json()
    assert ok["user"]["email"] == s.demo_email and ok["user"]["address"]


def test_forgot_password_with_emailed_code(client, monkeypatch):
    from app.security import rate_limit
    rate_limit._hits.clear()
    email = f"reset-{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"name": "R", "email": email, "password": "old-pass-123"})
    unknown = client.post("/api/auth/password/forgot", json={"email": "nobody-" + email}).json()
    sent = client.post("/api/auth/password/forgot", json={"email": email}).json()
    assert "demo_code" not in unknown and "challenge_id" not in sent                       # no enumeration hints
    code = sent["demo_code"]                                                                # demo mode in tests
    wrong = "000000" if code != "000000" else "111111"
    assert client.post("/api/auth/password/reset", json={"email": email, "code": wrong, "new_password": "new-pass-456"}).status_code == 401
    ok = client.post("/api/auth/password/reset", json={"email": email, "code": code, "new_password": "new-pass-456"})
    assert ok.status_code == 200 and ok.json()["user"]["email"] == email
    assert client.post("/api/auth/password/reset", json={"email": email, "code": code, "new_password": "x-pass-789"}).status_code == 401  # single use
    assert client.post("/api/auth/login", json={"email": email, "password": "old-pass-123"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "new-pass-456"}).status_code == 200


def test_demo_account_password_cannot_be_reset(client):
    from app.security import rate_limit
    rate_limit._hits.clear()
    r = client.post("/api/auth/password/forgot", json={"email": get_settings().demo_email})
    assert r.status_code == 403 and "demo account" in r.json()["error"]["message"]


def test_reserved_test_domains_show_the_code(client, monkeypatch):
    from app.security import rate_limit
    rate_limit._hits.clear()
    s = get_settings()
    monkeypatch.setattr(s, "email_verification", True)
    monkeypatch.setattr(s, "otp_demo_mode", False)                    # production settings: real email only...
    monkeypatch.setattr(s, "smtp_host", "smtp.example.invalid")
    monkeypatch.setattr(s, "smtp_from", "noreply@example.invalid")
    email = f"tester-{uuid.uuid4().hex[:6]}@example.com"
    sent = client.post("/api/auth/signup/code", json={"email": email}).json()
    assert len(sent["demo_code"]) == 6 and "Test email address" in sent["message"]   # ...except reserved test domains
    ok = client.post("/api/auth/signup", json={"name": "T", "email": email, "password": "s3cret-pass", "email_code": sent["demo_code"]})
    assert ok.status_code == 201
