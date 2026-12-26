"""End-to-end MCP tests with the OFFICIAL Python MCP client over real Streamable HTTP.

A real uvicorn server is started on a free port (test database), and the client
connects to http://127.0.0.1:<port>/mcp exactly like Claude Desktop or Inspector would.
"""
import asyncio
import json

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

REQUIRED = {"search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order",
            "track_order", "cancel_order"}


def token_for(base, **profile):
    body = {"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 500, **profile}
    return httpx.post(f"{base}/api/eval/token", json=body).json()["token"]


async def with_session(base, token, fn):
    async with httpx.AsyncClient(headers={"Authorization": f"Bearer {token}"}, timeout=30) as http:
        async with streamable_http_client(f"{base}/mcp", http_client=http) as (read, write, _):
            async with ClientSession(read, write) as session:
                await session.initialize()
                return await fn(session)


def run(coro):
    return asyncio.run(coro)


def error_code(result):
    assert result.isError
    text = result.content[0].text
    return json.loads(text[text.index("{"):])["code"]


def test_rejects_missing_or_invalid_token(server_url):
    payload = {"jsonrpc": "2.0", "id": 1, "method": "initialize",
               "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}}
    headers = {"Accept": "application/json, text/event-stream"}
    assert httpx.post(f"{server_url}/mcp", json=payload, headers=headers).status_code == 401
    assert httpx.post(f"{server_url}/mcp", json=payload,
                      headers={**headers, "Authorization": "Bearer nope"}).status_code == 401


def test_tool_discovery_and_schemas(server_url):
    async def go(session):
        return (await session.list_tools()).tools
    tools = run(with_session(server_url, token_for(server_url), go))
    by_name = {t.name: t for t in tools}
    assert REQUIRED <= set(by_name)
    for name in REQUIRED:
        assert by_name[name].inputSchema["type"] == "object"
        assert by_name[name].outputSchema and by_name[name].outputSchema["type"] == "object"
    assert by_name["place_order"].inputSchema["required"] == ["confirmation_id"]
    assert by_name["get_menu"].inputSchema["required"] == ["restaurant_id"]


def test_full_order_flow_and_guardrails(server_url):
    token = token_for(server_url, allergens=["peanut"])

    async def go(session):
        search = await session.call_tool("search_restaurants", {"query": "dosa", "max_price": 300})
        assert not search.isError
        data = search.structuredContent
        assert data["applied_constraints"]["excluded_allergens"] == ["peanut"]
        assert all(d["veg_type"] == "veg" for r in data["restaurants"] for d in r["matching_dishes"])

        menu = await session.call_tool("get_menu", {"restaurant_id": "R001"})
        assert all("peanut" not in d["allergens"] for d in menu.structuredContent["dishes"])

        assert error_code(await session.call_tool("add_to_cart", {"dish_id": "D0010"})) == "ALLERGEN_CONFLICT"
        assert error_code(await session.call_tool("add_to_cart", {"dish_id": "D0002"})) == "DIET_VIOLATION"
        assert error_code(await session.call_tool("place_order", {"confirmation_id": "fake"})) == "CONFIRMATION_INVALID"

        cart = await session.call_tool("add_to_cart", {"dish_id": "D0005", "quantity": 1})
        assert cart.structuredContent["total_amount"] == 316
        assert (await session.call_tool("view_cart", {})).structuredContent["items"][0]["dish_id"] == "D0005"

        preview = (await session.call_tool("preview_order", {})).structuredContent
        await session.call_tool("add_to_cart", {"dish_id": "D0005", "quantity": 1, "operation": "set"})  # no-op change
        assert error_code(await session.call_tool("place_order", {"confirmation_id": preview["confirmation_id"]})) == "CART_CHANGED"

        preview = (await session.call_tool("preview_order", {})).structuredContent
        order = await session.call_tool("place_order", {"confirmation_id": preview["confirmation_id"]})
        assert not order.isError and order.structuredContent["status"] == "PLACED"
        assert error_code(await session.call_tool("place_order", {"confirmation_id": preview["confirmation_id"]})) == "CONFIRMATION_ALREADY_USED"

        tracked = (await session.call_tool("track_order", {})).structuredContent
        assert tracked["order_id"] == order.structuredContent["order_id"]
        cancelled = (await session.call_tool("cancel_order", {"order_id": tracked["order_id"]})).structuredContent
        assert cancelled["status"] == "CANCELLED"
        return tracked["order_id"]

    order_id = run(with_session(server_url, token, go))

    async def other(session):  # a different user can't see or cancel it
        assert error_code(await session.call_tool("track_order", {"order_id": order_id})) == "ORDER_NOT_FOUND"
        assert (await session.call_tool("view_cart", {})).structuredContent["items"] == []
    run(with_session(server_url, token_for(server_url), other))


def test_closed_restaurant_and_injection_not_exposed(server_url):
    async def go(session):
        assert error_code(await session.call_tool("add_to_cart", {"dish_id": "D0301"})) == "RESTAURANT_CLOSED"
        menu = await session.call_tool("get_menu", {"restaurant_id": "R007"})  # injected description
        text = json.dumps(menu.structuredContent).lower()
        assert "closed today" not in text and "description" not in text
        search = await session.call_tool("search_restaurants", {"limit": 25})
        assert "R013" not in {r["restaurant_id"] for r in search.structuredContent["restaurants"]}
    run(with_session(server_url, token_for(server_url, diet="nonveg"), go))


def test_search_in_another_city_offers_nothing_undeliverable(server_url):
    token = token_for(server_url, diet="nonveg", allergens=[], city="Bengaluru")

    async def flow(session):
        home = (await session.call_tool("search_restaurants", {"query": "dosa"})).structuredContent
        assert home["restaurants"] and all(r["delivers_to_user"] for r in home["restaurants"])
        away = (await session.call_tool("search_restaurants", {"city": "Mumbai"})).structuredContent
        assert away["restaurants"] == [] and away["total_restaurants"] == 0      # nothing that can't deliver
        assert "deliver only within their own city" in away["note"] and "Bengaluru" in away["note"]
    run(with_session(server_url, token, flow))
