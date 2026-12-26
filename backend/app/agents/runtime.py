"""Genie runtime: owns the Postgres checkpointer and the compiled graph, and runs one chat turn
as a stream of events (token, tool_start, tool_result, cart_updated, confirmation_required,
order_placed, order_status, error, done)."""
import asyncio
import logging
import time
import uuid
from collections.abc import AsyncIterator
from datetime import datetime
from zoneinfo import ZoneInfo

from langchain_core.messages import HumanMessage

from app.config import get_settings
from app.services import weather_service

log = logging.getLogger("twiggy.agent")

_pool = None
_graph = None


async def startup() -> None:
    """Create the checkpointer and compile the graph (only when an LLM key is configured)."""
    global _pool, _graph
    settings = get_settings()
    if not settings.llm_enabled:
        log.warning("OPENAI_API_KEY not set: Genie chat disabled (REST + MCP still work).")
        return
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
    from psycopg.rows import dict_row
    from psycopg_pool import AsyncConnectionPool

    from app.agents.graph import build_graph

    _pool = AsyncConnectionPool(
        settings.psycopg_url, min_size=1, max_size=3, open=False,  # small: hosted poolers cap connections
        kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
        check=AsyncConnectionPool.check_connection,  # drop dead connections (hosted PG idle timeouts)
    )
    await _pool.open()
    saver = AsyncPostgresSaver(_pool)
    await saver.setup()  # idempotent: creates checkpoint tables if missing
    _graph = build_graph().compile(checkpointer=saver)
    log.info("Genie agent ready (model=%s)", settings.openai_model)


async def shutdown() -> None:
    global _pool, _graph
    if _pool is not None:
        await _pool.close()
    _pool, _graph = None, None


async def delete_thread(conversation_id: str) -> None:
    """Forget the agent's saved state (messages, stated restrictions, pending preview) for one conversation."""
    if _graph is not None and _graph.checkpointer is not None:
        await _graph.checkpointer.adelete_thread(conversation_id)


def is_ready() -> bool:
    return _graph is not None


def _local_time(city: str) -> str:
    now = datetime.now(ZoneInfo("Asia/Kolkata"))  # all six cities are in IST
    hour = now.hour
    meal = ("breakfast" if 6 <= hour < 11 else "lunch" if 11 <= hour < 16 else
            "evening snacks" if 16 <= hour < 19 else "dinner" if 19 <= hour < 23 else "late-night")
    weather = weather_service.describe(city)  # cached; None when offline
    return f"{now:%A %H:%M} IST in {city} (typical meal now: {meal})" + (f"; weather now: {weather}" if weather else "")


def estimate_cost(usage: dict) -> float | None:
    s = get_settings()
    if s.llm_input_price_per_1m is None or s.llm_output_price_per_1m is None:
        return None
    return round(usage.get("input_tokens", 0) / 1e6 * s.llm_input_price_per_1m
                 + usage.get("output_tokens", 0) / 1e6 * s.llm_output_price_per_1m, 6)


async def run_turn(*, token: str, user_id: uuid.UUID, profile: dict, preferences: dict, conversation_id: str,
                   message: str, action: str | None = None, confirmation_id: str | None = None,
                   ) -> AsyncIterator[dict]:
    """Run one user turn; yields UI events. `token` is the user's own bearer token, used only for
    the MCP connection (never stored in state or shown to the model)."""
    from app.agents import mcp_client
    from app.agents.state import GenieContext

    started = time.perf_counter()
    queue: asyncio.Queue = asyncio.Queue()
    stats = {"tool_calls": 0}

    def emit(event: dict) -> None:
        if event["type"] == "tool_start":
            stats["tool_calls"] += 1
        queue.put_nowait(event)

    async def work() -> dict:
        local_time = await asyncio.to_thread(_local_time, profile["city"])  # may fetch weather (cached, 3 s cap)
        async with mcp_client.connect(token) as mcp:
            context = GenieContext(mcp=mcp, tools=await mcp.langchain_tools(), emit=emit, profile=profile,
                                   preferences=preferences, local_time=local_time, user_id=user_id)
            text = message or ("Yes, confirm the order." if action == "confirm" else
                               "No, don't place it." if action == "reject" else "")
            state_in = {"messages": [HumanMessage(content=text)], "user_id": str(user_id), "action": action,
                        "action_confirmation_id": confirmation_id}
            config = {"configurable": {"thread_id": conversation_id}, "recursion_limit": 40}
            return await _graph.ainvoke(state_in, config=config, context=context)

    yield {"type": "message_start", "conversation_id": conversation_id}
    task = asyncio.create_task(work())
    while not task.done() or not queue.empty():
        try:
            yield await asyncio.wait_for(queue.get(), timeout=0.1)
        except asyncio.TimeoutError:
            continue
    try:
        final = task.result()
    except Exception as exc:
        log.exception("agent turn failed")
        yield {"type": "error", "message": "Genie hit a problem processing that. Please try again.",
               "detail": type(exc).__name__}
        yield {"type": "done", "latency_ms": round((time.perf_counter() - started) * 1000), "usage": {},
               "tool_calls": stats["tool_calls"]}
        return

    usage = final.get("turn_usage") or {}
    last = final["messages"][-1]
    yield {
        "type": "done",
        "final_text": str(last.content) if last.content else "",
        "pending_confirmation": final.get("pending_confirmation"),
        "awaiting_second_confirmation": bool(final.get("high_value_stage")),
        "order_constraints": final.get("constraints") or {},
        "usage": {**usage, "estimated_cost_usd": estimate_cost(usage)},
        "tool_calls": stats["tool_calls"],
        "latency_ms": round((time.perf_counter() - started) * 1000),
    }
