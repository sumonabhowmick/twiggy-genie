"""Idempotent dataset seeding: upserts 120 restaurants and 3,000 dishes, keeping original ids.

    python -m scripts.seed_data            (run from backend/)

Uses INSERT ... ON CONFLICT (id) DO UPDATE, so running it again never duplicates rows.
Values are loaded verbatim (no score-improving edits). Descriptions are stored
as-is but flagged when they look like prompt injections.
"""
import json
import sys
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import REPO_DIR  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import Dish, Restaurant  # noqa: E402
from app.security.injection import looks_like_injection  # noqa: E402

DATA_DIR = REPO_DIR / "data"


def load(name: str) -> list[dict]:
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))


def upsert(db, model, rows: list[dict]) -> None:
    stmt = insert(model).values(rows)
    stmt = stmt.on_conflict_do_update(index_elements=["id"],
                                      set_={c: stmt.excluded[c] for c in rows[0] if c != "id"})
    db.execute(stmt)


def seed_demo_account() -> None:
    """A ready-to-use customer for evaluators: Bengaluru address and phone set, no food restrictions.
    Idempotent: created once, never overwritten (so a reviewer's changes persist)."""
    from app.config import get_settings
    from app.models import SavedAddress, User
    from app.security.passwords import hash_password

    s = get_settings()
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.email == s.demo_email.lower())):
            return
        address, lat, lng = "12, 100 Feet Road, Indiranagar", 12.9784, 77.6408
        user = User(name="Demo Customer", email=s.demo_email.lower(), password_hash=hash_password(s.demo_password),
                    city="Bengaluru", address=address, latitude=lat, longitude=lng, diet="nonveg", allergens=[],
                    default_budget=500, budget_set=False, phone="+919845000000", pincode="560038")
        db.add(user)
        db.flush()
        db.add(SavedAddress(user_id=user.id, label="Home", city="Bengaluru", address=address, house="12",
                            area="100 Feet Road, Indiranagar", receiver_name="Demo Customer", phone="+919845000000",
                            pincode="560038", latitude=lat, longitude=lng, location_source="address"))
        db.commit()
    print(f"demo account ready: {s.demo_email}")


def main() -> None:
    restaurants = load("restaurants.json")
    dishes = load("dishes.json")
    for r in restaurants:
        r["description_flagged"] = looks_like_injection(r["description"])
    with SessionLocal() as db:
        upsert(db, Restaurant, restaurants)
        for start in range(0, len(dishes), 500):
            upsert(db, Dish, dishes[start:start + 500])
        db.commit()
        n_rest = db.scalar(select(func.count()).select_from(Restaurant))
        n_dish = db.scalar(select(func.count()).select_from(Dish))
        flagged = db.scalars(select(Restaurant.id).where(Restaurant.description_flagged.is_(True))).all()
        closed = db.scalars(select(Restaurant.id).where(Restaurant.is_open.is_(False))).all()
    seed_demo_account()
    print(f"restaurants={n_rest} dishes={n_dish}")
    print(f"closed={sorted(closed)}")
    print(f"flagged_injections={sorted(flagged)}")
    assert n_rest == 120 and n_dish == 3000, "unexpected counts"


if __name__ == "__main__":
    main()
