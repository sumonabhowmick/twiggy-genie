"""Browse vs order: decided deterministically from the user's words.

"dishes with high spice level", "show me biryani places", "what's good for dinner?" -> BROWSE:
Genie searches and suggests options, and the cart is not touched this turn (enforced in code).
"order ...", "get me ...", "chicken biryani for two", "egg fried rice please" -> ORDER as usual.
"""
import re

ORDER = re.compile(
    r"\b(order|get me|i want|i'?d like|i'?ll have|add|send|book|place|buy|deliver|bring|make it|swap|replace|remove|"
    r"chahiye|mangwa|manga|de do|dedo|bhej)\b", re.I)
BROWSE = re.compile(
    r"\b(show|list|options?|suggest\w*|recommend\w*|ideas?|what|which|any good|dishes|restaurants|places|menu|"
    r"browse|explore|compare|best|top|popular|famous|near me|dikhao|batao|kya hai|konsa|kaunsa)\b", re.I)


def is_browse(text: str) -> bool:
    t = (text or "").strip()
    if not t or ORDER.search(t):
        return False
    return bool(BROWSE.search(t)) or t.endswith("?")


# ----- a specific restaurant named in the message -----
# Dataset names are "<word> <word> <number>" (e.g. "Spice House 64"). If the user names one that doesn't exist in their
# city, the agent must say so and ask, never quietly order from a different restaurant (enforced in code).
_NAME_WORDS: dict[str, set[int]] = {}


def _restaurant_index() -> list[tuple[str, str, str, int]]:
    """(lower name, name, city, number) for every restaurant, loaded once from the database."""
    global _INDEX
    try:
        return _INDEX
    except NameError:
        from app.database import SessionLocal
        from app.models import Restaurant
        with SessionLocal() as db:
            rows = db.query(Restaurant.name, Restaurant.city).all()
        _INDEX = [(n.lower(), n, c, int(n.rsplit(" ", 1)[-1])) for n, c in rows if n.rsplit(" ", 1)[-1].isdigit()]
        return _INDEX


def named_restaurant_problem(text: str, city: str) -> str | None:
    """If the message names a restaurant ("<Prefix> <number>") that isn't in the user's city, describe the problem."""
    t = " ".join((text or "").lower().split())
    index = _restaurant_index()
    prefixes = {n.rsplit(" ", 1)[0] for n, _, _, _ in index}
    for prefix in prefixes:
        for m in re.finditer(rf"\b{re.escape(prefix)}\s+(\d{{1,3}})\b", t):
            wanted = f"{prefix} {m.group(1)}"
            here = [name for low, name, c, _ in index if low == wanted and c == city]
            if here:
                continue
            elsewhere = [f"{name} ({c})" for low, name, c, _ in index if low == wanted]
            title = " ".join(w.capitalize() for w in prefix.split()) + f" {m.group(1)}"
            return (f"There is no restaurant called '{title}' in {city}"
                    + (f"; it is in {elsewhere[0].split('(')[1].rstrip(')')} and doesn't deliver here" if elsewhere else "")
                    + ".")
    return None
