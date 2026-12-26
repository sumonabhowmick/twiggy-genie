"""LangGraph state and per-run context.

State is checkpointed in Postgres per conversation (thread_id = conversation id).
It contains NO bearer token: auth is passed via GenieContext, which is
never persisted and never shown to the LLM.
"""
from dataclasses import dataclass, field
from typing import Annotated, Any, TypedDict

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages


class GenieState(TypedDict, total=False):
    messages: Annotated[list[AnyMessage], add_messages]
    user_id: str
    constraints: dict  # tighten-only, merged every turn (budget, allergens, diet, max_eta_minutes)
    pending_confirmation: dict | None  # last preview, valid only for the very next user message
    high_value_stage: bool  # True after first approval of a >₹2,000 order
    action: str | None  # "confirm" / "reject" from UI buttons for this turn
    action_confirmation_id: str | None
    route: str
    iterations: int
    cart_changed: bool  # an add_to_cart succeeded during this turn
    auto_previewed: bool
    preview_presented: bool  # auto preview shown without another agent reply (no repeated summary)
    turn_usage: dict  # token usage for this turn
    browse: bool  # this turn only shows options: cart tools are blocked in code
    missing_restaurant: str | None  # the user named a restaurant not in their city: cart tools blocked this turn


@dataclass
class GenieContext:
    """Runtime-only objects (not checkpointed)."""
    mcp: Any  # app.agents.mcp_client.TwiggyMCPClient (authenticated for this user)
    tools: list  # LangChain tool schemas from MCP (place_order excluded)
    emit: Any  # callable(event: dict) for streaming
    profile: dict = field(default_factory=dict)
    preferences: dict = field(default_factory=dict)
    local_time: str = ""
    user_id: Any = None  # used only for trusted in-process cart parking (never shown to the model)
