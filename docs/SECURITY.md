# Security model

| Threat | Defence (in code) | Where |
|---|---|---|
| LLM or MCP client orders without consent | `place_order` needs a single-use `confirmation_id` from `preview_order`, bound to user, cart id, version, content hash, profile hash and total, with a 5-min TTL. Consumed by a conditional `UPDATE … WHERE consumed_at IS NULL`, plus a unique `orders.confirmation_id`. Genie's LLM never receives `place_order`. | `services/order_service.py`, `services/confirmation_service.py`, `agents/graph.py` |
| Stale approval ("yes" to an old preview) | Any cart or profile change invalidates every open confirmation. Genie accepts approval only as the very next user message after a preview. | `cart_service.invalidate_confirmations`, `graph.load_context` |
| Allergen or diet slips | One rule module used by search, menu, add, preview and place. Profile is the baseline; requests can only tighten. | `services/guardrail_service.py` |
| Budget overrun | Explicit budget ("under ₹300") saved on the cart as a hard limit on the full total. Above default budget or ₹2,000 needs an explicit ack flag, plus Genie asks twice. | `cart_service.update_cart`, `order_service.place_order` |
| Prompt injection in restaurant data | Descriptions are stored but never returned by REST/MCP or shown to the LLM (allowlisted serializers). Flagged on seed and logged. Sensitive actions (approve, place, address) are impossible for the LLM. Delivery address always comes from the authenticated profile. | `services/serializers.py`, `security/injection.py` |
| Hallucinated ids, prices | Tools return real ids; the server validates every id; totals are always computed server-side. | `cart_service`, `order_service` |
| IDOR / cross-user access | Identity only from the verified JWT. Every query is filtered by `user_id`. Other users' ids look like "not found". | `routes/deps.py`, `mcp/auth.py`, services |
| MCP session leakage | Stateless Streamable HTTP. The SDK `TokenVerifier` runs on every request, and the user is resolved from that request's `request.user`. | `mcp/server.py`, `mcp/auth.py` |
| Token forgery | HS256 with pinned algorithm; `iss`, `aud`, `exp` required. | `security/jwt.py` |
| Password theft | bcrypt; hashes never returned. The login error is identical for unknown email and wrong password. | `security/passwords.py`, `auth_service` |
| Brute force / abuse | Per-IP sliding-window limits on auth (20/min), eval tokens (120/min) and chat (30/min). | `security/rate_limit.py` |
| Duplicate orders | Row locks (`SELECT … FOR UPDATE`) on confirmation and cart. No automatic retry of `place_order`. | `order_service.place_order` |
| Info leaks | Generic 500 body; stack traces only in server logs; tokens never logged or stored in agent state. | `main.py`, `agents/state.py` |
| Secrets in git | `.env` gitignored; `.env.example` holds placeholders only. | `.gitignore` |

**Limits:** listed allergens come from menu data and can't rule out cross-contamination. The rate limiter is in-memory (single instance). An MCP `confirmation_id` proves a preview happened, not that a human consented. External clients must run their own approval UI.
