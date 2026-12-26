"""Test setup: an isolated `<db>_test` database, schema created fresh, dataset seeded once.

Never touches the dev/prod database: the URL's database name is suffixed with _test.
"""
import os
import re
from pathlib import Path

from dotenv_values import load_env  # tiny local helper below

ENV = load_env(Path(__file__).resolve().parent.parent / ".env")
base_url = os.environ.get("TEST_DATABASE_URL") or re.sub(r"/([^/?]+)(\?|$)", r"/\1_test\2", ENV["DATABASE_URL"], count=1)
os.environ["DATABASE_URL"] = base_url
os.environ["OPENAI_API_KEY"] = ""  # agent disabled in unit/integration tests
os.environ.setdefault("ORDER_SIMULATION_SPEED", "60")
os.environ["EMAIL_VERIFICATION"] = "false"  # most tests sign up/log in directly; test_auth turns it on
os.environ["SMTP_HOST"] = ""          # tests never send real email, whatever backend/.env says
os.environ["OTP_DEMO_MODE"] = "true"

import pytest  # noqa: E402
import socket  # noqa: E402
import threading  # noqa: E402
import time  # noqa: E402

import httpx  # noqa: E402
import uvicorn  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402

from app.config import get_settings  # noqa: E402


def _ensure_database(url: str) -> None:
    name = url.rsplit("/", 1)[1].split("?")[0]
    admin = create_engine(url.rsplit("/", 1)[0] + "/postgres", isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        if not conn.scalar(text("SELECT 1 FROM pg_database WHERE datname = :n"), {"n": name}):
            conn.execute(text(f'CREATE DATABASE "{name}"'))
    admin.dispose()


@pytest.fixture(scope="session", autouse=True)
def database():
    assert get_settings().database_url.split("?")[0].endswith("_test"), "refusing to run tests on a non-test DB"
    _ensure_database(get_settings().database_url)
    from app.database import Base, engine
    import app.models  # noqa: F401
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    from scripts.seed_data import main as seed
    seed()
    yield


@pytest.fixture(scope="session")
def server_url(database):
    """One real uvicorn server for the whole run (REST + MCP share it, like production)."""
    from app.main import app
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(150):
        if server.started:
            break
        time.sleep(0.1)
    assert server.started, "test server failed to start"
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join(timeout=10)


@pytest.fixture(scope="session")
def client(server_url):
    with httpx.Client(base_url=server_url, timeout=30) as http:
        yield http


@pytest.fixture
def db():
    from app.database import SessionLocal
    session = SessionLocal()
    yield session
    session.close()


def make_token(client, diet="veg", allergens=None, city="Bengaluru", budget=500) -> str:
    response = client.post("/api/eval/token", json={"diet": diet, "allergens": allergens or [], "city": city,
                                                    "budget": budget})
    assert response.status_code == 200, response.text
    return response.json()["token"]


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(autouse=True)
def offline_pincode_lookup(monkeypatch):
    """Tests never call OpenStreetMap: pincodes resolve to their city's centre (marked precise)."""
    from app.services import geo_service
    from app.utils.distance import CITY_CENTERS

    def fake(pincode):
        city = geo_service.city_for_pincode(pincode)
        if city is None:
            return None
        lat, lng = CITY_CENTERS[city]
        return {"pincode": pincode, "city": city, "area": "Test Area", "latitude": lat + 0.01, "longitude": lng + 0.01, "precise": True}
    monkeypatch.setattr(geo_service, "lookup", fake)
    monkeypatch.setattr(geo_service, "locate_area", lambda area, pincode, city, near: None)
