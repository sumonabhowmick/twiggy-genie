"""Tiny in-memory sliding-window rate limiter (per client IP, per bucket).

Good enough for a single-instance deployment. With several instances you'd
move this to Redis or the edge proxy.
"""
import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import Request

from app.services.errors import TwiggyError

_hits: dict[tuple[str, str], deque] = defaultdict(deque)
_lock = Lock()


def check(request: Request, bucket: str, limit: int, window_seconds: int = 60) -> None:
    ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (
        request.client.host if request.client else "unknown")
    key, now = (bucket, ip), time.monotonic()
    with _lock:
        hits = _hits[key]
        while hits and now - hits[0] > window_seconds:
            hits.popleft()
        if len(hits) >= limit:
            raise TwiggyError("RATE_LIMITED", f"Too many requests; try again in a minute.")
        hits.append(now)


def limiter(bucket: str, limit: int, window_seconds: int = 60):
    """FastAPI dependency factory."""
    def dependency(request: Request) -> None:
        check(request, bucket, limit, window_seconds)
    return dependency
