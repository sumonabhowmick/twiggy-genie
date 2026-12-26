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
