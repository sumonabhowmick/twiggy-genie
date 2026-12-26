"""Deterministic extraction of ordering constraints from user text (English + Hinglish).

Why not let the LLM do it? These values are safety/budget limits. Regexes are
predictable, testable and can't be talked out of a constraint. The extracted
values are merged (tighten-only) into conversation state and injected into
every MCP cart/search call, and the server enforces them again.
"""
import re

from app.services.guardrail_service import stricter_diet
from app.utils.normalization import ALLERGEN_GROUPS, normalize_allergen

_NUM = r"(\d{2,6})"
_CUR = r"(?:₹|rs\.?|inr|rupees?|rupaye|rupay|rupee)?"
BUDGET_PATTERNS = [
    rf"(?:under|below|less than|within|max(?:imum)?|up ?to|budget(?: of| is)?|not more than|cheaper than)\s*{_CUR}\s*{_NUM}",
    rf"{_CUR}\s*{_NUM}\s*{_CUR}\s*(?:ke andar|ke andr|se kam|tak|ke neeche|ke niche|ke under|or less|max)",
]
ETA_PATTERN = r"(?:in|within|under|below|arrives? in|delivered in|less than|max)\s*(\d{1,3})\s*(?:min|mins|minutes|minute)\b|(\d{1,3})\s*(?:min|mins|minutes)\s*(?:ke andar|me|mein|or less|max)"
ALLERGEN_PATTERNS = [
    r"\b(?:no|without|avoid|zero|bina)\s+([a-z ]{3,20}?)(?=[,.!?]|\s+(?:and|or|please|i|im|i'm|under|in|for|that)\b|$)",
    r"\ballergic to\s+([a-z ]{3,20}?)(?=[,.!?]|\s+(?:and|or|please|so|under)\b|$)",
    r"\b([a-z]{3,12}(?: [a-z]{3,6})?)[- ]free\b",
    r"\b([a-z]{3,12})\s+(?:nahi|nahin|mat|nai)\b",
]
JAIN = re.compile(r"\bjain\b")
VEG = re.compile(r"\b(?:i am|i'm|im|main|mai)\s+(?:a\s+)?(?:pure\s+)?(?:veg|vegetarian)\b|\bveg only\b|\bonly veg\b|\bvegetarian\b|\bshakahari\b|\bveg (?:khana|food|meal|lunch|dinner|options?)\b"
                 # any standalone "veg" ("spicy veg chahiye", "kuch veg") that isn't "non veg"/"non-veg"/"nonveg"
                 r"|(?<!non )(?<!non-)\bveg\b")
EGG = re.compile(r"\beggetarian\b")


def _allergen_tokens(phrase: str) -> list[str]:
    phrase = phrase.strip()
    found: list[str] = []
    candidates = [phrase] + phrase.split()
    for candidate in candidates:
        if candidate in ALLERGEN_GROUPS:
            found += ALLERGEN_GROUPS[candidate]
        canonical = normalize_allergen(candidate)
        if canonical:
            found.append(canonical)
    return found


def extract(text: str) -> dict:
    """Return any constraints stated in this message: budget, max_eta_minutes, allergens, diet."""
    lowered = (text or "").lower().replace(",", ", ")
    result: dict = {}

    budgets = [int(m) for pattern in BUDGET_PATTERNS for m in re.findall(pattern, lowered)]
    budgets = [b for b in budgets if 50 <= b <= 100000]
    if budgets:
        result["budget"] = min(budgets)

    eta_match = re.search(ETA_PATTERN, lowered)
    if eta_match:
        minutes = int(eta_match.group(1) or eta_match.group(2))
        if 10 <= minutes <= 180:
            result["max_eta_minutes"] = minutes

    allergens: set[str] = set()
    for pattern in ALLERGEN_PATTERNS:
        for phrase in re.findall(pattern, lowered):
            allergens.update(_allergen_tokens(phrase))
    if allergens:
        result["allergens"] = sorted(allergens)

    if JAIN.search(lowered):
        result["diet"] = "jain"
    elif EGG.search(lowered):
        result["diet"] = "eggetarian"
    elif VEG.search(lowered):
        result["diet"] = "veg"
    return result


def merge(existing: dict | None, new: dict) -> dict:
    """Tighten-only merge across turns."""
    merged = dict(existing or {})
    if "budget" in new:
        merged["budget"] = min(merged.get("budget", new["budget"]), new["budget"])
    if "max_eta_minutes" in new:
        merged["max_eta_minutes"] = min(merged.get("max_eta_minutes", new["max_eta_minutes"]), new["max_eta_minutes"])
    if "allergens" in new:
        merged["allergens"] = sorted(set(merged.get("allergens", [])) | set(new["allergens"]))
    if "diet" in new:
        merged["diet"] = stricter_diet(merged.get("diet"), new["diet"])
    return merged
