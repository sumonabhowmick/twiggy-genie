"""JWT access tokens (HS256). The same token works for REST and as the MCP bearer token."""
import uuid
from datetime import datetime, timedelta, timezone

import jwt

from app.config import get_settings

ISSUER = "twiggy-genie"
AUDIENCE = "twiggy-api"


def create_access_token(user_id: uuid.UUID, expires_minutes: int | None = None) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    minutes = expires_minutes or settings.access_token_expire_minutes
    payload = {
        "sub": str(user_id),
        "iss": ISSUER,
        "aud": AUDIENCE,
        "iat": now,
        "exp": now + timedelta(minutes=minutes),
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict | None:
    """Return the claims if signature, expiry, issuer and audience are valid, else None."""
    settings = get_settings()
    try:
        return jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],  # pinned: prevents alg=none / alg confusion
            audience=AUDIENCE,
            issuer=ISSUER,
            options={"require": ["exp", "sub", "iat"]},
        )
    except jwt.PyJWTError:
        return None


def user_id_from_token(token: str) -> uuid.UUID | None:
    claims = decode_access_token(token)
    if not claims:
        return None
    try:
        return uuid.UUID(claims["sub"])
    except (ValueError, KeyError):
        return None
