# Connecting an MCP client to Twiggy

Endpoint: `https://13-54-150-103.sslip.io/mcp` (local: `http://localhost:8010/mcp`) · Transport: **Streamable HTTP** (stateless) · Auth: `Authorization: Bearer <token>`

## 1. Get a token

```bash
curl -X POST "https://13-54-150-103.sslip.io/api/eval/token" -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"eyJ..."}
```
PowerShell:
```powershell
$t = (Invoke-RestMethod -Method Post -Uri "https://13-54-150-103.sslip.io/api/eval/token" -ContentType "application/json" `
  -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}').token
```
A real account's token works too: `POST /api/auth/login` (email + password) returns a `challenge_id` and emails a 6-digit code; `POST /api/auth/login/verify` with `challenge_id` and `code` returns `access_token`.

## 2. MCP Inspector (verified)

```bash
npx @modelcontextprotocol/inspector --cli https://13-54-150-103.sslip.io/mcp --transport http \
  --header "Authorization: Bearer $TOKEN" --method tools/list
npx @modelcontextprotocol/inspector --cli https://13-54-150-103.sslip.io/mcp --transport http \
  --header "Authorization: Bearer $TOKEN" --method tools/call --tool-name get_menu --tool-arg restaurant_id=R001
```
UI mode: `npx @modelcontextprotocol/inspector`, choose *Streamable HTTP*, URL `…/mcp`, add header `Authorization: Bearer …`.

## 3. Claude Desktop / Cursor

Claude Desktop and Cursor can reach remote HTTP servers through the `mcp-remote` bridge, which sends a custom header:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://13-54-150-103.sslip.io/mcp", "--header", "Authorization:Bearer ${TWIGGY_TOKEN}"],
      "env": { "TWIGGY_TOKEN": "eyJ..." }
    }
  }
}
```
Cursor (`.cursor/mcp.json`) also accepts native remote servers:
```json
{ "mcpServers": { "twiggy": { "url": "https://13-54-150-103.sslip.io/mcp", "headers": { "Authorization": "Bearer eyJ..." } } } }
```
(These configs follow the clients' documented formats. We verified with the official Python client and MCP Inspector, not with Claude Desktop itself.)

## 4. Tools

| Tool | Required args | Notes |
|---|---|---|
| `search_restaurants` | none | `query, city, cuisine, diet, allergens, max_price, min_rating, max_eta_minutes, min/max_spice_level, limit`. Profile diet and allergens are always enforced. |
| `get_menu` | `restaurant_id` | Eligible dishes only by default; `include_ineligible=true` lists unsafe ones marked `eligible:false`. |
| `add_to_cart` | `dish_id` | `quantity`, `operation` (add/set/remove), `replace_dish_id` (atomic swap), `replace_cart`, `max_cart_total`, `avoid_allergens`, `diet` (tighten-only, saved on the cart). |
| `view_cart` | none | Server-computed totals, ETA, validation, budget warnings. |
| `preview_order` | none | Returns `confirmation_id` (single use, 5 min) and `required_acknowledgements`. |
| `place_order` | `confirmation_id` | `high_value_acknowledged` (total > ₹2,000), `budget_acknowledged` (total > default budget). |
| `track_order` | none | `order_id` defaults to latest. |
| `cancel_order` | none | `order_id` defaults to latest. Allowed before OUT_FOR_DELIVERY. |

Errors come back as `isError: true` with text `Error executing tool <name>: {"code": "...", "message": "...", "details": {...}}`.
Codes: `ALLERGEN_CONFLICT, DIET_VIOLATION, BUDGET_EXCEEDED, RESTAURANT_CLOSED, INVALID_QUANTITY, EMPTY_CART, CONFIRMATION_REQUIRED, CONFIRMATION_INVALID, CONFIRMATION_EXPIRED, CONFIRMATION_ALREADY_USED, CART_CHANGED, PROFILE_CHANGED, HIGH_VALUE_CONFIRMATION_REQUIRED, BUDGET_CONFIRMATION_REQUIRED, ORDER_NOT_FOUND, CANCELLATION_NOT_ALLOWED, CART_RESTAURANT_CONFLICT`.

### Example flow
```
search_restaurants {"query":"dosa","max_price":300}
add_to_cart        {"dish_id":"D0005","quantity":1}
preview_order      {}                          -> {"confirmation_id":"cnf_…","total_amount":316,…}
# show the summary to the user and get their yes
place_order        {"confirmation_id":"cnf_…"} -> {"order_id":"…","status":"PLACED"}
track_order        {}
```

**On consent:** a confirmation id proves a preview of *this exact cart* happened in the last 5 minutes. It cannot prove that a human approved. Genie adds that guarantee (only a user message or button can trigger `place_order`). An external client is responsible for asking its user before calling `place_order`.
