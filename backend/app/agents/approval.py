"""Deterministic classification of the user's reply to an order preview.

Only a message made ENTIRELY of approval words counts as approval. "yes but
make it two" is not approval (it's an edit and goes back to the agent). The
LLM is never asked "did the user approve?", so neither the model nor
injected text can manufacture consent.
"""
import re

STRONG_APPROVAL = {
    "yes", "y", "yeah", "yep", "yup", "sure", "ok", "okay", "confirm", "confirmed", "place", "proceed",
    "haan", "han", "ha", "haa", "ji", "theek", "thik", "chalega", "done", "book", "go", "approve", "approved",
}
FILLER = {
    "it", "the", "order", "ahead", "do", "please", "pls", "plz", "now", "that", "sounds", "good", "perfect",
    "great", "kar", "karo", "kardo", "do", "hai", "this", "my", "and", "yes", "absolutely", "definitely",
    "go", "with", "one", "thanks", "thank", "you", "bhai", "dost", "abhi", "ise", "isse",
}
REJECTION = {"no", "nope", "nah", "cancel", "dont", "don't", "stop", "wait", "nahi", "nahin", "mat", "not",
             "never", "abort", "hold"}


def _words(text: str) -> list[str]:
    return re.findall(r"[a-z']+", (text or "").lower())


def is_approval(text: str) -> bool:
    words = _words(text)
    if not words or len(words) > 8:
        return False
    if any(w in REJECTION for w in words):
        return False
    return any(w in STRONG_APPROVAL for w in words) and all(w in STRONG_APPROVAL or w in FILLER for w in words)


def is_rejection(text: str) -> bool:
    words = _words(text)
    return bool(words) and len(words) <= 4 and any(w in REJECTION for w in words) and \
        all(w in REJECTION or w in FILLER for w in words)
