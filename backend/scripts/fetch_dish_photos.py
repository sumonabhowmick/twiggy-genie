"""Download the hand-picked dish photos from Pixabay into the frontend.

Each photo below was chosen by looking at search candidates and keeping only images that really show
that dish. Dishes with no faithful photo are left out on purpose; the UI shows a neutral tile for them.
Pixabay's licence allows free use without attribution, and its API terms ask apps to download images
rather than hotlink them, which is what this does.

Usage (needs PIXABAY_API_KEY in backend/.env or the environment):
    python -m scripts.fetch_dish_photos
"""
import json
import os
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "frontend" / "public" / "dishes"
MANIFEST = ROOT / "frontend" / "src" / "lib" / "dishPhotos.json"

# Base dish name (variant suffixes like "(Special)" removed) -> Pixabay image id.
PICKS = {
    "Aloo Paratha": 7078451, "Butter Chicken": 6465556, "Chettinad Chicken": 760528,
    "Chicken Kathi Roll": 10387272, "Chocolate Brownie": 4967195, "Chole Bhature": 10217334,
    "Crab Masala": 3498868, "Egg Biryani": 7009118, "Egg Fried Rice": 1762493, "Fish Fry": 8140118,
    "Fruit Custard": 3640501, "Grilled Chicken Bowl": 4921539, "Gulab Jamun": 7183474,
    "Hyderabadi Chicken Biryani": 4625963, "Idli Sambar": 2408818, "Kadai Paneer": 6950991,
    "Kung Pao Chicken": 5700078, "Masala Dosa": 1768906, "Medu Vada": 6305691, "Millet Khichdi": 6525549,
    "Mutton Biryani": 10548776, "Mysore Masala Dosa": 1768906, "Paneer Biryani": 6950990,
    "Paneer Butter Masala": 8991043, "Paneer Tikka Salad": 7279394, "Pani Puri": 7104501,
    "Pav Bhaji": 8806044, "Peanut Chikki": 10262238, "Prawn Curry": 139166, "Quinoa Salad": 1822176,
    "Rasmalai": 5885584, "Rava Upma": 346484, "Rogan Josh": 7249247, "Schezwan Fried Rice": 6297407,
    "Sprouts Chaat": 3978521, "Veg Dum Biryani": 6964062, "Veg Hakka Noodles": 7286737,
    "Veg Manchurian": 6971355, "Veg Thali": 6056720,
}


# Dishes with no faithful Pixabay photo. The owner supplies these files by hand in frontend/public/dishes/;
# they are listed in the manifest so they appear as soon as the file exists (the UI falls back if missing).
LOCAL_ONLY = ["Bhel Puri", "Chilli Paneer", "Dabeli", "Dal Makhani", "Jeera Rice", "Lemon Rice", "Vada Pav"]


def api_key() -> str:
    if os.environ.get("PIXABAY_API_KEY"):
        return os.environ["PIXABAY_API_KEY"]
    env = ROOT / "backend" / ".env"
    for line in env.read_text(encoding="utf8").splitlines() if env.exists() else []:
        if line.startswith("PIXABAY_API_KEY="):
            return line.split("=", 1)[1].strip()
    raise SystemExit("PIXABAY_API_KEY is not set (backend/.env or environment).")


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "twiggy-photo-fetch/1.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def main() -> None:
    key = api_key()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest, downloaded = {}, {}
    for name, image_id in sorted(PICKS.items()):
        target = OUT_DIR / f"{slug(name)}.jpg"
        if image_id in downloaded:  # same photo reused for two dish names
            target.write_bytes(downloaded[image_id])
        else:
            query = urllib.parse.urlencode({"key": key, "id": image_id})
            hit = json.loads(fetch(f"https://pixabay.com/api/?{query}"))["hits"][0]
            downloaded[image_id] = fetch(hit["webformatURL"])  # 640 px wide
            target.write_bytes(downloaded[image_id])
            time.sleep(0.7)  # stay well under the 100 requests/minute limit
        manifest[name] = f"/dishes/{target.name}"
        print(f"{name:28} -> {target.name}")
    for name in LOCAL_ONLY:
        manifest[name] = f"/dishes/{slug(name)}.jpg"
        print(f"{name:28} -> {slug(name)}.jpg ({'present' if (OUT_DIR / f'{slug(name)}.jpg').exists() else 'add by hand'})")
    manifest = dict(sorted(manifest.items()))
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf8")
    print(f"{len(manifest)} photos, manifest at {MANIFEST.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
