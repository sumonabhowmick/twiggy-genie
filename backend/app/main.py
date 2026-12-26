"""FastAPI application: REST API + MCP server (/mcp) + Genie chat, in one ASGI app."""
import contextlib
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.mcp.server import mcp_server
from app.routes import auth, carts, eval as eval_routes, extras, offers, orders, restaurants, users
from app.services.errors import TwiggyError
from app.utils.logging import configure_logging

configure_logging()
log = logging.getLogger("twiggy")
settings = get_settings()

mcp_app = mcp_server.streamable_http_app()  # Starlette app exposing POST/GET/DELETE /mcp


@contextlib.asynccontextmanager
async def lifespan(app: FastAPI):
    # The MCP session manager owns a task group that must live for the whole app.
    async with mcp_server.session_manager.run():
        from app.agents import runtime  # imported lazily: optional LLM dependency
        await runtime.startup()
        try:
            yield
        finally:
            await runtime.shutdown()


app = FastAPI(
    title="Twiggy Genie API",
    version="1.0.0",
    description="Twiggy commerce API, Twiggy MCP server (/mcp) and the Genie agent.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.frontend_url.split(",") if o.strip()],
    allow_credentials=False,  # bearer tokens, not cookies
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Mcp-Session-Id"],
)


@app.exception_handler(TwiggyError)
async def twiggy_error_handler(_: Request, exc: TwiggyError):
    return JSONResponse(status_code=exc.http_status, content=exc.to_dict())


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_: Request, exc: RequestValidationError):
    errors = [{"loc": e.get("loc"), "msg": e.get("msg")} for e in exc.errors()]
    return JSONResponse(status_code=422, content={
        "ok": False, "error": {"code": "VALIDATION_ERROR", "message": "Invalid request.", "details": {"errors": errors}}})


@app.exception_handler(Exception)
async def unhandled_error_handler(_: Request, exc: Exception):
    log.exception("unhandled error")  # stack trace goes to logs, never to the client
    return JSONResponse(status_code=500, content={
        "ok": False, "error": {"code": "INTERNAL_ERROR", "message": "Something went wrong.", "details": {}}})


@app.get("/health", tags=["health"])
def health():
    return {"status": "ok", "llm_enabled": settings.llm_enabled,
            "model": settings.openai_model if settings.llm_enabled else None, "mcp_endpoint": "/mcp"}


for module in (auth, users, restaurants, carts, orders, offers, extras, eval_routes):
    app.include_router(module.router)

from app.routes import chat  # noqa: E402  (after routers above, keeps import order readable)

app.include_router(chat.router)

# Mounted LAST at the root: FastAPI routes match first, and the MCP app serves /mcp
# (plus /.well-known/oauth-protected-resource metadata).
app.mount("/", mcp_app)
