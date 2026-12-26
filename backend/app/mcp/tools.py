"""The eight Twiggy MCP tools.

Each tool:
  1. resolves the user from the authenticated request (never from arguments),
  2. calls the shared service layer in a worker thread (sync SQLAlchemy),
  3. returns a typed Pydantic model, or raises ToolError with a structured JSON
     error ({"code", "message", "details"}) so clients get isError=true.
"""
import json
from collections.abc import Callable
from typing import Annotated, Any, Literal

import anyio
from mcp.server.fastmcp import Context, FastMCP
from mcp.server.fastmcp.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import Field

from app.database import session_scope
from app.mcp.auth import user_id_from_context
from app.mcp.schemas import CartOutput, MenuOutput, OrderOutput, PreviewOutput, SearchOutput
from app.models import User
from app.services import cart_service, order_service, restaurant_service
from app.services.errors import TwiggyError
from app.services.restaurant_service import SearchFilters


async def _run(ctx: Context, fn: Callable[[Any, User], dict]) -> dict:
    """Run `fn(db, user)` for the authenticated user in a thread, mapping domain errors."""
    try:
        user_id = user_id_from_context(ctx)
    except TwiggyError as exc:
        raise ToolError(json.dumps(exc.to_dict()["error"])) from exc

    def work() -> dict:
        with session_scope() as db:
            user = db.get(User, user_id)
            if user is None:
                raise TwiggyError("UNAUTHORIZED", "User no longer exists.")
            return fn(db, user)

    try:
        return await anyio.to_thread.run_sync(work)
    except TwiggyError as exc:
        raise ToolError(json.dumps(exc.to_dict()["error"])) from exc


READ_ONLY = ToolAnnotations(readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False)


def register_tools(mcp: FastMCP) -> None:
    @mcp.tool(annotations=READ_ONLY)
    async def search_restaurants(
        ctx: Context,
        query: Annotated[str | None, Field(description="Dish, restaurant or cuisine words, e.g. 'paneer biryani'")] = None,
        city: Annotated[str | None, Field(description="Defaults to the user's city. Restaurants deliver only within the user's own city, so another city returns no restaurants (with a note).")] = None,
        cuisine: Annotated[str | None, Field(description="South Indian, Chinese, Street Food, Healthy, North Indian, Seafood, Biryani, Desserts")] = None,
        diet: Annotated[Literal["veg", "jain", "eggetarian", "nonveg"] | None, Field(description="Extra diet restriction for this request (can only tighten the profile)")] = None,
        allergens: Annotated[list[str] | None, Field(description="Extra allergens to exclude, e.g. ['peanut']")] = None,
        max_price: Annotated[int | None, Field(ge=0, description="Max price per dish in rupees")] = None,
        min_rating: Annotated[float | None, Field(ge=0, le=5)] = None,
        max_eta_minutes: Annotated[int | None, Field(ge=1, description="Max delivery ETA (prep + travel)")] = None,
        min_spice_level: Annotated[int | None, Field(ge=0, le=5)] = None,
        max_spice_level: Annotated[int | None, Field(ge=0, le=5)] = None,
        limit: Annotated[int, Field(ge=1, le=25)] = 10,
    ) -> SearchOutput:
        """Search open restaurants by their eligible dishes. The user's diet and allergens from
        their profile (and constraints saved on their cart) are ALWAYS enforced, so every
        returned dish is safe to order. Returns real restaurant/dish ids, prices and ETAs."""
        filters = SearchFilters(query=query, city=city, cuisine=cuisine, diet=diet, allergens=allergens,
                                max_price=max_price, min_rating=min_rating, max_eta_minutes=max_eta_minutes,
                                min_spice_level=min_spice_level, max_spice_level=max_spice_level, limit=limit)
        def run(db, user):
            out = restaurant_service.search(db, user, filters)
            if out["city"] != user.city:
                # Only restaurants that can deliver to this user are ever offered over MCP.
                out = {**out, "restaurants": [], "total_restaurants": 0,
                       "note": f"Twiggy restaurants deliver only within their own city, and this user is in {user.city}, "
                               f"so {out['city']} restaurants can't take their order. Search without the city argument "
                               f"to see {user.city} restaurants."}
            return out
        return SearchOutput.model_validate(await _run(ctx, run))

    @mcp.tool(annotations=READ_ONLY)
    async def get_menu(
        ctx: Context,
        restaurant_id: Annotated[str, Field(description="Restaurant id, e.g. 'R001'")],
        query: Annotated[str | None, Field(description="Filter dishes by name words")] = None,
        max_price: Annotated[int | None, Field(ge=0)] = None,
        max_eta_minutes: Annotated[int | None, Field(ge=1)] = None,
        min_spice_level: Annotated[int | None, Field(ge=0, le=5)] = None,
        max_spice_level: Annotated[int | None, Field(ge=0, le=5)] = None,
        include_ineligible: Annotated[bool, Field(description="Also list unsafe dishes, marked eligible=false (they still can't be added)")] = False,
        limit: Annotated[int, Field(ge=1, le=25)] = 25,
    ) -> MenuOutput:
        """Menu of one restaurant. By default only dishes the user can safely order are returned."""
        return MenuOutput.model_validate(await _run(ctx, lambda db, u: restaurant_service.get_menu(
            db, u, restaurant_id, query=query, max_price=max_price, max_eta_minutes=max_eta_minutes,
            min_spice_level=min_spice_level, max_spice_level=max_spice_level,
            include_ineligible=include_ineligible, limit=limit)))

    @mcp.tool(annotations=ToolAnnotations(readOnlyHint=False, destructiveHint=False, openWorldHint=False))
    async def add_to_cart(
        ctx: Context,
        dish_id: Annotated[str, Field(description="Dish id, e.g. 'D0001'")],
        quantity: Annotated[int, Field(ge=0, le=20, description="Quantity to add (operation=add) or the new quantity (operation=set)")] = 1,
        operation: Annotated[Literal["add", "set", "remove"], Field(description="add: increase; set: set exact quantity (0 removes); remove: delete the dish")] = "add",
        replace_dish_id: Annotated[str | None, Field(description="Atomically swap: remove this dish id and add dish_id")] = None,
        replace_cart: Annotated[bool, Field(description="Allow clearing a cart from a different restaurant (ask the user first)")] = False,
        max_cart_total: Annotated[int | None, Field(gt=0, description="User's explicit budget for this order in rupees (whole cart incl. delivery). Saved on the cart; can only be lowered.")] = None,
        avoid_allergens: Annotated[list[str] | None, Field(description="Extra allergens the user mentioned for this order. Saved on the cart; can only be added to.")] = None,
        diet: Annotated[Literal["veg", "jain", "eggetarian", "nonveg"] | None, Field(description="Stricter diet the user asked for in this order")] = None,
    ) -> CartOutput:
        """Add, change or remove a dish in the user's cart (one restaurant per cart). Rejects dishes that
        break the user's diet or contain their allergens, closed restaurants, bad quantities, and
        anything that would exceed the order budget. Any change invalidates earlier previews."""
        return CartOutput.model_validate(await _run(ctx, lambda db, u: cart_service.update_cart(
            db, u, dish_id=dish_id, quantity=quantity, operation=operation, replace_dish_id=replace_dish_id,
            replace_cart=replace_cart, max_cart_total=max_cart_total, avoid_allergens=avoid_allergens, diet=diet)))

    @mcp.tool(annotations=READ_ONLY)
    async def view_cart(ctx: Context) -> CartOutput:
        """Current cart with server-computed subtotal, delivery fee, total, ETA, safety validation and budget warnings."""
        return CartOutput.model_validate(await _run(ctx, lambda db, u: cart_service.cart_view(db, u)))

    @mcp.tool(annotations=ToolAnnotations(readOnlyHint=False, destructiveHint=False, openWorldHint=False))
    async def preview_order(ctx: Context) -> PreviewOutput:
        """Re-validate the cart and return the final order summary plus a single-use confirmation_id
        (expires in 5 minutes). Show the summary to the user and get explicit approval before place_order."""
        return PreviewOutput.model_validate(await _run(ctx, order_service.preview_order))

    @mcp.tool(annotations=ToolAnnotations(readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False))
    async def place_order(
        ctx: Context,
        confirmation_id: Annotated[str, Field(description="confirmation_id returned by preview_order")],
        high_value_acknowledged: Annotated[bool, Field(description="Required true when the total is above ₹2,000 and the user explicitly confirmed it twice")] = False,
        budget_acknowledged: Annotated[bool, Field(description="Required true when the total exceeds the user's default budget and the user agreed")] = False,
    ) -> OrderOutput:
        """Place the order for the current cart. Fails unless confirmation_id is valid, unexpired, unused,
        belongs to this user, and the cart/profile have not changed since preview_order. Only call this
        after the user explicitly approved the preview."""
        return OrderOutput.model_validate(await _run(ctx, lambda db, u: order_service.place_order(
            db, u, confirmation_id, high_value_acknowledged=high_value_acknowledged,
            budget_acknowledged=budget_acknowledged)))

    @mcp.tool(annotations=READ_ONLY)
    async def track_order(
        ctx: Context,
        order_id: Annotated[str | None, Field(description="Order id; defaults to the user's latest order")] = None,
    ) -> OrderOutput:
        """Current (simulated) status, timeline and remaining time for an order."""
        return OrderOutput.model_validate(await _run(ctx, lambda db, u: order_service.track_order(db, u, order_id)))

    @mcp.tool(annotations=ToolAnnotations(readOnlyHint=False, destructiveHint=True, idempotentHint=True, openWorldHint=False))
    async def cancel_order(
        ctx: Context,
        order_id: Annotated[str | None, Field(description="Order id; defaults to the user's latest order")] = None,
        reason: Annotated[str | None, Field(max_length=300)] = None,
    ) -> OrderOutput:
        """Cancel an order. Allowed only before it is OUT_FOR_DELIVERY."""
        return OrderOutput.model_validate(await _run(ctx, lambda db, u: order_service.cancel_order(db, u, order_id, reason)))
