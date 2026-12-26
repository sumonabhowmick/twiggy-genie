"""MCP bearer authentication via the official SDK's TokenVerifier protocol.

The SDK's BearerAuthBackend calls verify_token() on EVERY HTTP request to
/mcp. Invalid or expired tokens get a 401 before any tool code runs. The
verified identity is attached to that request (request.user), so tools
resolve the user per request: no globals, no cross-session leakage.
"""
import uuid

import anyio
from mcp.server.auth.provider import AccessToken
from mcp.server.fastmcp import Context

from app.database import session_scope
from app.models import User
from app.security.jwt import decode_access_token
from app.services.errors import TwiggyError


class JWTTokenVerifier:
    async def verify_token(self, token: str) -> AccessToken | None:
        claims = decode_access_token(token)
        if not claims:
            return None

        def user_exists() -> bool:
            with session_scope() as db:
                return db.get(User, uuid.UUID(claims["sub"])) is not None

        try:
            if not await anyio.to_thread.run_sync(user_exists):
                return None
        except ValueError:
            return None
        return AccessToken(
            token=token, client_id=claims["sub"], subject=claims["sub"], scopes=["twiggy"],
            expires_at=int(claims["exp"]), claims={"iss": claims.get("iss")},
        )


def user_id_from_context(ctx: Context) -> uuid.UUID:
    """Resolve the authenticated user for THIS request (never from tool arguments)."""
    request = ctx.request_context.request
    auth_user = getattr(request, "user", None) if request is not None else None
    access_token = getattr(auth_user, "access_token", None)
    if access_token is None or not access_token.subject:
        raise TwiggyError("UNAUTHORIZED", "Missing or invalid bearer token.")
    return uuid.UUID(access_token.subject)
