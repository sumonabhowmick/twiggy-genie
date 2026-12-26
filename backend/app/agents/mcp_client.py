"""Genie's MCP client: a real Streamable HTTP connection to Twiggy's own /mcp endpoint,
authenticated with the current user's bearer token (same path external assistants use)."""
import contextlib
import json
import time
from datetime import timedelta

import httpx
from langchain_mcp_adapters.tools import load_mcp_tools
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

from app.config import get_settings

# The LLM never gets place_order: only the graph's approval node may call it.
LLM_HIDDEN_TOOLS = {"place_order"}


def parse_tool_error(text: str) -> dict:
    """Tool errors arrive as 'Error executing tool X: {"code": ..., "message": ...}'."""
    start = text.find("{")
    if start >= 0:
        try:
            return json.loads(text[start:])
        except json.JSONDecodeError:
            pass
    return {"code": "TOOL_ERROR", "message": text[:500]}


class TwiggyMCPClient:
    def __init__(self, session: ClientSession):
        self.session = session

    async def langchain_tools(self) -> list:
        tools = await load_mcp_tools(self.session)
        return [t for t in tools if t.name not in LLM_HIDDEN_TOOLS]

    async def call(self, name: str, arguments: dict) -> dict:
        """Call a tool. Returns {ok, data | error, duration_ms}."""
        started = time.perf_counter()
        result = await self.session.call_tool(name, arguments, read_timeout_seconds=timedelta(seconds=30))
        duration_ms = round((time.perf_counter() - started) * 1000)
        text = "".join(getattr(c, "text", "") for c in result.content)
        if result.isError:
            error = parse_tool_error(text)
            return {"ok": False, "error": error, "duration_ms": duration_ms}
        data = result.structuredContent
        if data is None:
            try:
                data = json.loads(text)
            except (json.JSONDecodeError, TypeError):
                data = {"text": text}
        if isinstance(data, dict) and set(data) == {"result"}:  # FastMCP wraps non-object outputs
            data = data["result"]
        return {"ok": True, "data": data, "duration_ms": duration_ms}


@contextlib.asynccontextmanager
async def connect(token: str, url: str | None = None):
    """Open an authenticated MCP session for one chat turn."""
    url = url or get_settings().mcp_server_url
    async with httpx.AsyncClient(headers={"Authorization": f"Bearer {token}"},
                                 timeout=httpx.Timeout(30, read=60)) as http:
        async with streamable_http_client(url, http_client=http) as (read, write, _):
            async with ClientSession(read, write) as session:
                await session.initialize()
                yield TwiggyMCPClient(session)
