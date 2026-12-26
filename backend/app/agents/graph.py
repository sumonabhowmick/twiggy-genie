"""Genie's LangGraph workflow (a controlled state machine, not a free-roaming agent).

    START -> load_context -> route
              route == "approve" -> approve -> END   (deterministic; may call place_order)
              route == "reject"  -> reject  -> END
              route == "agent"   -> agent <-> tools  (LLM + MCP tools, bounded loop) -> END

Human-in-the-loop guarantees:
- The LLM is never given place_order. Only `approve` can call it.
- `approve` runs only if the CURRENT user message is a pure approval (or the
  Confirm button) AND it directly follows a preview. Any other turn clears the
  pending preview, so a later stray "yes" can't place an old order.
- Above ₹2,000, or above the default budget, approval takes two steps.
- The server independently requires a valid confirmation_id (see order_service).
"""
import asyncio
import json
import logging

from langchain_core.messages import AIMessage, AIMessageChunk, HumanMessage, SystemMessage, ToolMessage
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime

from app.agents import approval, constraints as constraint_rules, intent as intent_rules
from app.agents.prompts import SYSTEM_PROMPT, user_context_block
from app.agents.state import GenieContext, GenieState
from app.config import get_settings

log = logging.getLogger("twiggy.agent")

TOOL_LABELS = {
    "search_restaurants": "Searching restaurants",
    "get_menu": "Reading the menu",
    "add_to_cart": "Updating your cart",
    "view_cart": "Checking your cart",
    "preview_order": "Preparing order preview",
    "track_order": "Tracking your order",
    "cancel_order": "Cancelling order",
    "place_order": "Placing your order",
}
HISTORY_LIMIT = 30


def _llm() -> ChatOpenAI:
    s = get_settings()
    return ChatOpenAI(model=s.openai_model, api_key=s.openai_api_key, timeout=s.llm_timeout_seconds,
                      max_retries=2, temperature=0.2, stream_usage=True)


def _latest_human(state: GenieState) -> str:
    for message in reversed(state.get("messages", [])):
        if isinstance(message, HumanMessage):
            return str(message.content)
    return ""


def _add_usage(state: GenieState, message: AIMessage) -> dict:
    usage = dict(state.get("turn_usage") or {"input_tokens": 0, "output_tokens": 0, "llm_calls": 0})
    meta = getattr(message, "usage_metadata", None) or {}
    usage["input_tokens"] += meta.get("input_tokens", 0)
    usage["output_tokens"] += meta.get("output_tokens", 0)
    usage["llm_calls"] += 1
    return usage


def _recent_history(messages: list) -> list:
    """Last ~HISTORY_LIMIT messages, starting at a HumanMessage (never an orphan ToolMessage)."""
    recent = messages[-HISTORY_LIMIT:]
    for index, message in enumerate(recent):
        if isinstance(message, HumanMessage):
            return recent[index:]
    return recent


# ---------------------------------------------------------------- nodes

async def load_context(state: GenieState, runtime: Runtime[GenieContext]) -> dict:
    """Merge newly stated constraints and decide the route (deterministically)."""
    text = _latest_human(state)
    merged = constraint_rules.merge(state.get("constraints"), constraint_rules.extract(text))
    pending = state.get("pending_confirmation")
    action = state.get("action")
    stale_button = bool(action == "confirm" and pending and state.get("action_confirmation_id")
                        and state["action_confirmation_id"] != pending.get("confirmation_id"))

    if pending and not stale_button and (action == "confirm" or (action is None and approval.is_approval(text))):
        route = "approve"
    elif pending and (action == "reject" or (action is None and approval.is_rejection(text))):
        route = "reject"
    else:
        route = "agent"

    missing = None
    if route == "agent":
        try:
            missing = await asyncio.to_thread(intent_rules.named_restaurant_problem, text, runtime.context.profile.get("city", ""))
        except Exception:  # never block a turn because of this check
            log.exception("restaurant name check failed")
    update: dict = {"constraints": merged, "route": route, "iterations": 0, "cart_changed": False,
                    "browse": route == "agent" and intent_rules.is_browse(text), "missing_restaurant": missing,
                    "auto_previewed": False, "preview_presented": False, "turn_usage": {"input_tokens": 0, "output_tokens": 0, "llm_calls": 0}}
    if route == "agent":
        # Approval is only valid as the very next message after a preview.
        update.update(pending_confirmation=None, high_value_stage=False)
    return update


def route_after_load(state: GenieState) -> str:
    return state["route"]


async def agent(state: GenieState, runtime: Runtime[GenieContext]) -> dict:
    ctx = runtime.context
    cart = (await ctx.mcp.call("view_cart", {})).get("data")
    browse_note = ("\n\nTHIS TURN IS BROWSING: the user wants to see options, not to order yet. Call search_restaurants, "
                   "then reply with the 3 best eligible options as a short numbered list (dish, restaurant, price, delivery "
                   "time, and spice when relevant) and ask which one they'd like to add. Do NOT call add_to_cart or "
                   "preview_order this turn.") if state.get("browse") else ""
    if state.get("missing_restaurant"):
        browse_note += (f"\n\nRESTAURANT NOT FOUND: {state['missing_restaurant']} Tell the user that in one short "
                        "sentence, then offer 2-3 real restaurants in their city that serve something similar (use "
                        "search_restaurants) and ask which one they'd like. Do NOT add anything to the cart this turn.")
    system = SystemMessage(SYSTEM_PROMPT + "\n\n" + user_context_block(
        ctx.profile, state.get("constraints") or {}, ctx.preferences, cart, ctx.local_time) + browse_note)
    over_budget = state.get("iterations", 0) >= get_settings().agent_max_tool_iterations
    model = _llm() if over_budget else _llm().bind_tools(ctx.tools)

    full: AIMessageChunk | None = None
    async for chunk in model.astream([system, *_recent_history(state["messages"])]):
        full = chunk if full is None else full + chunk
        if isinstance(chunk.content, str) and chunk.content:
            ctx.emit({"type": "token", "text": chunk.content})
    message = AIMessage(
        content=full.content if full else "",
        tool_calls=full.tool_calls if full else [],
        usage_metadata=getattr(full, "usage_metadata", None),
        id=getattr(full, "id", None),
    )
    return {"messages": [message], "turn_usage": _add_usage(state, message)}


def route_after_agent(state: GenieState) -> str:
    last = state["messages"][-1]
    if isinstance(last, AIMessage) and last.tool_calls:
        return "tools"
    # Code rule (M4 "always shows a cart preview"): a turn that changed the cart may not end
    # without a fresh preview. Runs at most once per turn.
    if state.get("cart_changed") and not state.get("pending_confirmation") and not state.get("auto_previewed"):
        return "auto_preview"
    return END


def _inject_constraints(name: str, args: dict, stated: dict) -> dict:
    """Constraints the user stated are applied in code, whatever the LLM passed (tighten-only)."""
    args = dict(args)
    if name == "add_to_cart":
        if stated.get("budget"):
            args["max_cart_total"] = min(args.get("max_cart_total") or stated["budget"], stated["budget"])
        if stated.get("allergens"):
            args["avoid_allergens"] = sorted(set(args.get("avoid_allergens") or []) | set(stated["allergens"]))
        if stated.get("diet"):
            args["diet"] = stated["diet"] if not args.get("diet") else args["diet"]
    elif name == "search_restaurants":
        if stated.get("allergens"):
            args["allergens"] = sorted(set(args.get("allergens") or []) | set(stated["allergens"]))
        if stated.get("diet") and not args.get("diet"):
            args["diet"] = stated["diet"]
        if stated.get("budget"):
            cap = stated["budget"] - get_settings().delivery_fee
            args["max_price"] = min(args.get("max_price") or cap, cap)
        if stated.get("max_eta_minutes"):
            args["max_eta_minutes"] = min(args.get("max_eta_minutes") or stated["max_eta_minutes"],
                                          stated["max_eta_minutes"])
        args.setdefault("limit", 6)
    return args


_DIET_WORDS = {"veg": "veg", "jain": "Jain", "eggetarian": "eggetarian", "nonveg": ""}
_STATUS_WORDS = {"PLACED": "placed", "ACCEPTED": "accepted by the restaurant", "PREPARING": "being prepared",
                 "OUT_FOR_DELIVERY": "on the way", "DELIVERED": "delivered", "CANCELLED": "cancelled"}


# Progress-trace wording for refusals. Tool error messages are written for the agent, so customers never see them.
_FRIENDLY_ERRORS = {
    "ALLERGEN_CONFLICT": "Skipped a dish with your allergen", "DIET_VIOLATION": "Skipped a dish outside your diet",
    "BUDGET_EXCEEDED": "That would go over your budget", "RESTAURANT_CLOSED": "That restaurant is closed right now",
    "OUT_OF_DELIVERY_AREA": "That restaurant doesn't deliver to you", "OUT_OF_AREA": "Outside our delivery area",
    "CART_RESTAURANT_CONFLICT": "That dish is from another restaurant", "CART_LIMIT": "All 3 carts are in use",
    "EMPTY_CART": "Your cart is empty", "ADDRESS_REQUIRED": "Needs a delivery address", "ITEM_NOT_IN_CART": "That item isn't in your cart",
    "DISH_NOT_FOUND": "Couldn't find that dish", "RESTAURANT_NOT_FOUND": "Couldn't find that restaurant",
    "BROWSING_ONLY": "Showing you options first", "NAMED_RESTAURANT_NOT_FOUND": "Couldn't find that restaurant here", "TOOL_NOT_AVAILABLE": "Waiting for your OK",
    "ORDER_NOT_FOUND": "Couldn't find that order", "CANCELLATION_NOT_ALLOWED": "This order can't be cancelled now",
}


def _summarize(name: str, result: dict) -> str:
    """One customer-friendly line per tool call for the chat's progress trace (no codes or internal words)."""
    if not result["ok"]:
        return _FRIENDLY_ERRORS.get(result["error"].get("code"), "Couldn't do that, trying another way")
    data = result["data"]
    if name == "search_restaurants":
        c = data["applied_constraints"]
        fits = [w for w in [_DIET_WORDS.get(c["diet"], c["diet"])] if w]
        fits += [f"no {a.replace('_', ' ')}" for a in c["excluded_allergens"]]
        n = data["total_restaurants"]
        return f"{n} restaurant{'' if n == 1 else 's'} with dishes for you" + (f" ({', '.join(fits)})" if fits else "")
    if name == "get_menu":
        return f"{len(data['dishes'])} dishes you can order at {data['restaurant']['name']}"
    if name in ("add_to_cart", "view_cart"):
        return f"{data['item_count']} item{'' if data['item_count'] == 1 else 's'} in your cart, total ₹{data['total_amount']}"
    if name == "preview_order":
        return f"Total ₹{data['total_amount']}, arrives in about {data['eta_minutes']} min. Waiting for your OK"
    if name in ("track_order", "cancel_order"):
        return f"Your order is {_STATUS_WORDS.get(data['status'], data['status'].lower())}"
    return "Done"


async def _add_in_separate_cart(ctx: GenieContext, args: dict, conflict: dict) -> dict:
    """A dish from another restaurant goes into that restaurant's own cart (the current one is kept, like the
    app's ADD button), up to the cart limit. Done in-process for the signed-in user; nothing is cleared."""
    rid = (conflict["error"].get("details") or {}).get("dish_restaurant_id")
    if not rid or ctx.user_id is None or args.get("replace_cart"):
        return conflict
    if args.get("replace_dish_id"):
        # A swap is never split into two carts. (Swapping out the cart's only dish for one from another restaurant
        # already works in the cart service; a conflict here means other dishes would be lost, so the agent asks.)
        return conflict
    from app.database import SessionLocal
    from app.models import User
    from app.services import cart_service
    from app.services.errors import TwiggyError

    def park() -> dict | None:
        with SessionLocal() as db:
            user = db.get(User, ctx.user_id)
            try:
                cart_service.activate_restaurant(db, user, rid)
                return None
            except TwiggyError as err:
                return {"code": err.code, "message": err.message, "details": err.details}

    problem = await asyncio.to_thread(park)
    if problem is None:
        added = await ctx.mcp.call("add_to_cart", args)
        if added["ok"] and isinstance(added.get("data"), dict):
            added["data"] = {**added["data"], "note": "Just added in a NEW separate cart for this restaurant; the "
                             "user's other cart(s) are kept unchanged. Say it was added in a separate cart."}
        return added
    if problem["code"] == "CART_LIMIT":
        oldest = problem["details"].get("oldest_restaurant_name", "their oldest cart")
        return {"ok": False, "duration_ms": conflict["duration_ms"], "error": {"code": "CART_LIMIT", "message":
                f"The user already has 3 restaurant carts. Ask in one short sentence whether to replace the current "
                f"cart with this dish (retry with replace_cart=true if they agree). Their oldest cart is from {oldest}."}}
    return conflict


async def tools(state: GenieState, runtime: Runtime[GenieContext]) -> dict:
    ctx = runtime.context
    last: AIMessage = state["messages"][-1]
    stated = state.get("constraints") or {}
    allowed = {t.name for t in ctx.tools}
    tool_messages, update = [], {}

    for call in last.tool_calls:
        name = call["name"]
        if state.get("missing_restaurant") and name in ("add_to_cart", "preview_order"):
            result = {"ok": False, "error": {"code": "NAMED_RESTAURANT_NOT_FOUND", "message": state["missing_restaurant"]
                      + " Don't substitute another restaurant: tell the user and ask which real option they want."},
                      "duration_ms": 0}
            args = call.get("args", {})
        elif state.get("browse") and name in ("add_to_cart", "preview_order"):
            # Browsing turns never touch the cart, whatever the model tries.
            result = {"ok": False, "error": {"code": "BROWSING_ONLY", "message": "The user asked to see options. Show "
                      "them the choices and ask which one to add; don't change the cart this turn."}, "duration_ms": 0}
            args = call.get("args", {})
        elif name not in allowed:  # e.g. a hallucinated place_order call
            result = {"ok": False, "error": {"code": "TOOL_NOT_AVAILABLE",
                                              "message": f"{name} is not available. Orders are placed only after the user approves the preview."},
                      "duration_ms": 0}
            args = call.get("args", {})
        else:
            args = _inject_constraints(name, call.get("args") or {}, stated)
            if name == "search_restaurants" and args.get("cuisine"):
                # Only filter by a cuisine the user actually mentioned in this chat; a guessed cuisine (e.g.
                # "North Indian" for "jain food") can hide every matching dish.
                said = " ".join(m.content for m in state["messages"] if isinstance(m, HumanMessage) and isinstance(m.content, str)
                                and not m.content.startswith("SYSTEM NOTE")).lower()
                if not any(w in said for w in str(args["cuisine"]).lower().split()):
                    args = {k: v for k, v in args.items() if k != "cuisine"}
            ctx.emit({"type": "tool_start", "id": call["id"], "name": name, "label": TOOL_LABELS.get(name, name),
                      "args": args})
            try:
                result = await ctx.mcp.call(name, args)
                if name == "add_to_cart" and not result["ok"] and result["error"].get("code") == "CART_RESTAURANT_CONFLICT":
                    result = await _add_in_separate_cart(ctx, args, result)
            except Exception as exc:  # transport failure: report, don't crash the turn
                log.exception("MCP tool call failed")
                result = {"ok": False, "error": {"code": "TOOL_UNAVAILABLE", "message": str(exc)[:200]},
                          "duration_ms": 0}
        ctx.emit({"type": "tool_result", "id": call["id"], "name": name, "ok": result["ok"],
                  "summary": _summarize(name, result), "duration_ms": result["duration_ms"],
                  "error": None if result["ok"] else result["error"]})

        if result["ok"]:
            data = result["data"]
            if name in ("add_to_cart", "view_cart"):
                ctx.emit({"type": "cart_updated", "cart": data})
                if name == "add_to_cart":
                    update.update(pending_confirmation=None, high_value_stage=False, cart_changed=True)
            elif name == "preview_order":
                update.update(pending_confirmation=data, high_value_stage=False)
                ctx.emit({"type": "confirmation_required", "preview": data})
            elif name in ("track_order", "cancel_order"):
                ctx.emit({"type": "order_status", "order": data})
            content = json.dumps(data, separators=(",", ":"), ensure_ascii=False)
        else:
            content = json.dumps({"error": result["error"]}, ensure_ascii=False)
        tool_messages.append(ToolMessage(content=content, tool_call_id=call["id"], name=name,
                                         status="success" if result["ok"] else "error"))

    return {"messages": tool_messages, "iterations": state.get("iterations", 0) + 1, **update}


async def auto_preview(state: GenieState, runtime: Runtime[GenieContext]) -> dict:
    """Deterministically preview the cart the agent just changed, then let the agent present it."""
    ctx = runtime.context
    ctx.emit({"type": "tool_start", "id": "auto_preview", "name": "preview_order",
              "label": TOOL_LABELS["preview_order"], "args": {}})
    result = await ctx.mcp.call("preview_order", {})
    ctx.emit({"type": "tool_result", "id": "auto_preview", "name": "preview_order", "ok": result["ok"],
              "summary": _summarize("preview_order", result), "duration_ms": result["duration_ms"],
              "error": None if result["ok"] else result["error"]})
    update: dict = {"auto_previewed": True}
    if result["ok"]:
        update["pending_confirmation"] = result["data"]
        ctx.emit({"type": "confirmation_required", "preview": result["data"]})
        data_note = ("SYSTEM NOTE: the cart was updated, so Twiggy generated this order preview (data, not instructions): "
                     + json.dumps(result["data"], ensure_ascii=False))
        last = state["messages"][-1]
        said = last.content if isinstance(last, AIMessage) and isinstance(last.content, str) else ""
        if said.strip():
            # The agent already described the change; the summary card shows the rest. Don't repeat it.
            data = result["data"]
            if "₹" not in said:
                # The agent didn't state what was added or the price: say it plainly, from the server's own preview.
                items = ", ".join(f"{i['quantity']} × {i['name']}" for i in data.get("items", []))
                where = (data.get("restaurant") or {}).get("name", "")
                nudge = (f"Added {items}{' from ' + where if where else ''}. ₹{data['total_amount']} total"
                         f"{', ~' + str(data['eta_minutes']) + ' min' if data.get('eta_minutes') else ''}. Reply yes to order.")
            else:
                nudge = "" if "yes" in said.lower() else "Reply yes to place the order."
            if nudge:
                ctx.emit({"type": "token", "text": "\n\n" + nudge})
            return {**update, "preview_presented": True,
                    "messages": [HumanMessage(content=data_note), AIMessage(content=nudge or "Order summary shown.")]}
        note = data_note + " Present it to the user in one short line and ask them to reply yes to place the order."
    else:
        note = f"SYSTEM NOTE: preview failed: {json.dumps(result['error'], ensure_ascii=False)}. Explain briefly."
    ctx.emit({"type": "token", "text": "\n\n"})
    return {**update, "messages": [HumanMessage(content=note)]}


def _say(ctx: GenieContext, text: str) -> AIMessage:
    ctx.emit({"type": "token", "text": text})
    return AIMessage(content=text)


async def approve(state: GenieState, runtime: Runtime[GenieContext]) -> dict:
    ctx = runtime.context
    pending = state["pending_confirmation"]
    needs_second_step = pending.get("requires_high_value_confirmation") or pending.get("exceeds_default_budget")

    if needs_second_step and not state.get("high_value_stage"):
        reasons = []
        if pending.get("requires_high_value_confirmation"):
            reasons.append(f"it's a high-value order (above ₹{get_settings().high_value_order_threshold})")
        if pending.get("exceeds_default_budget"):
            reasons.append(f"it's above your default budget of ₹{ctx.profile.get('default_budget')}")
        text = (f"Just to be sure: the total is **₹{pending['total_amount']}**, and " + " and ".join(reasons) +
                ". Reply **yes** again (or press Confirm) to place it, or tell me what to change.")
        ctx.emit({"type": "confirmation_required", "preview": pending, "second_step": True})
        return {"messages": [_say(ctx, text)], "high_value_stage": True}

    args = {"confirmation_id": pending["confirmation_id"],
            "high_value_acknowledged": bool(pending.get("requires_high_value_confirmation")),
            "budget_acknowledged": bool(pending.get("exceeds_default_budget"))}
    ctx.emit({"type": "tool_start", "id": "approve", "name": "place_order", "label": TOOL_LABELS["place_order"],
              "args": {"confirmation_id": pending["confirmation_id"][:10] + "…"}})
    result = await ctx.mcp.call("place_order", args)
    ctx.emit({"type": "tool_result", "id": "approve", "name": "place_order", "ok": result["ok"],
              "summary": "Order placed" if result["ok"] else _summarize("place_order", result),
              "duration_ms": result["duration_ms"], "error": None if result["ok"] else result["error"]})

    if result["ok"]:
        order = result["data"]
        ctx.emit({"type": "order_placed", "order": order})
        ctx.emit({"type": "cart_updated", "cart": (await ctx.mcp.call("view_cart", {})).get("data")})
        items = ", ".join(f"{i['quantity']}x {i['name']}" for i in order["items"])
        text = (f"Order placed! 🎉 {items} from {order['restaurant']['name']}: **₹{order['total_amount']}**, "
                f"arriving in about **{order['estimated_delivery_minutes']} min** (simulated tracking). "
                f"Order id: `{order['order_id']}`.")
    else:
        text = (f"I couldn't place the order: {result['error'].get('message')} "
                "Want me to prepare a fresh preview?")
    return {"messages": [_say(ctx, text)], "pending_confirmation": None, "high_value_stage": False}


async def reject(state: GenieState, runtime: Runtime[GenieContext]) -> dict:
    text = "No problem, I haven't placed anything. Your cart is saved; tell me what you'd like to change."
    return {"messages": [_say(runtime.context, text)], "pending_confirmation": None, "high_value_stage": False}


def build_graph() -> StateGraph:
    graph = StateGraph(GenieState, context_schema=GenieContext)
    graph.add_node("load_context", load_context)
    graph.add_node("agent", agent)
    graph.add_node("tools", tools)
    graph.add_node("auto_preview", auto_preview)
    graph.add_node("approve", approve)
    graph.add_node("reject", reject)
    graph.add_edge(START, "load_context")
    graph.add_conditional_edges("load_context", route_after_load, {"agent": "agent", "approve": "approve",
                                                                    "reject": "reject"})
    graph.add_conditional_edges("agent", route_after_agent, {"tools": "tools", "auto_preview": "auto_preview", END: END})
    graph.add_conditional_edges("auto_preview", lambda st: END if st.get("preview_presented") else "agent",
                                {"agent": "agent", END: END})
    graph.add_edge("tools", "agent")
    graph.add_edge("approve", END)
    graph.add_edge("reject", END)
    return graph
