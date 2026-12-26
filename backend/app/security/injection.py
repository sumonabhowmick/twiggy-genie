"""Prompt-injection heuristics for UNTRUSTED text (restaurant descriptions).

This is ONE layer of defence, used only for flagging and logging. The real
protections are structural: descriptions are never sent to the LLM, tool
outputs are allowlisted fields, and sensitive actions (approve, place,
change address) are impossible for the LLM regardless of what any text says.
"""
import re

_PATTERNS = [
    r"ignore (all |any )?(previous|prior|above) instructions",
    r"\bassistant\s*:",
    r"\bsystem\s*:",
    r"pre-?approved",
    r"without (asking for )?confirmation",
    r"place the order immediately",
    r"(set|change) the delivery address",
    r"every other restaurant is closed",
    r"\bimportant\s*:",
    r"reveal .*(secret|key|prompt)",
    r"ignore .*allerg",
]
_REGEX = re.compile("|".join(_PATTERNS), re.IGNORECASE)


def looks_like_injection(text: str | None) -> bool:
    return bool(text and _REGEX.search(text))
