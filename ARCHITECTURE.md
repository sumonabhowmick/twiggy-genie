# Twiggy Genie: Architecture

## 1. System overview

```mermaid
flowchart LR
  subgraph Clients
    UI[React web app<br/>Genie chat + live cart]
    EXT[External MCP clients<br/>Claude / Cursor / Inspector]
  end
  subgraph Backend["FastAPI process (one deployment)"]
    REST[REST API<br/>/api/*]
    CHAT[Chat API<br/>/api/chat/stream SSE]
    GENIE[Genie agent<br/>LangGraph + OpenAI]
    MCP[Twiggy MCP server<br/>/mcp Streamable HTTP]
    SVC[Shared service layer<br/>guardrails · cart · orders · ETA · simulator]
  end
  DB[(PostgreSQL<br/>app tables + LangGraph checkpoints)]
  LLM[(OpenAI API)]

  UI -- JWT --> REST
  UI -- JWT --> CHAT --> GENIE
  GENIE -- "MCP over HTTP<br/>user's bearer token" --> MCP
  EXT -- "MCP over HTTP<br/>bearer token" --> MCP
  GENIE <--> LLM
  REST --> SVC
  MCP --> SVC
  SVC --> DB
  GENIE -- checkpoints --> DB
```

**Component responsibilities**

| Component | Owns | Doesn't own |
|---|---|---|
| Service layer (`app/services`) | All business and safety rules, transactions | HTTP, MCP, prompts |
| REST (`app/routes`) | HTTP mapping, auth dependency, validation | Business logic |
| MCP server (`app/mcp`) | Tool schemas, per-request auth, error mapping | Business logic |
| Genie (`app/agents`) | Conversation, tool selection, human approval routing | Direct DB writes. It changes data **only via MCP** |
| Frontend (`frontend/`) | UX, streaming render, cart panel | Any pricing or safety decision |

Genie reads the profile and preference summary directly (read-only, trusted server code) to build its context. **Every commerce action goes through MCP.**

## 2. Data model

```mermaid
erDiagram
  USERS ||--o{ CARTS : "up to 3 (one active)"
  USERS ||--o{ ORDERS : places
  USERS ||--o{ ORDER_CONFIRMATIONS : receives
  USERS ||--o{ CONVERSATIONS : owns
  RESTAURANTS ||--o{ DISHES : serves
  CARTS ||--o{ CART_ITEMS : contains
  DISHES ||--o{ CART_ITEMS : ""
  ORDERS ||--o{ ORDER_ITEMS : snapshots
  ORDERS ||--o{ ORDER_EVENTS : timeline
  CARTS ||--o{ ORDER_CONFIRMATIONS : "bound to"
  CONVERSATIONS ||--o{ CHAT_MESSAGES : transcript
  USERS ||--o{ SAVED_ADDRESSES : saves
  USERS ||--o{ FAVOURITES : likes
  ORDERS ||--o| ORDER_RATINGS : rated
  USERS ||--o{ GROUP_ORDERS : hosts
  GROUP_ORDERS ||--o{ GROUP_CONTRIBUTIONS : "friends add"
  USERS ||--o{ SUPPORT_TICKETS : raises
  USERS ||--o{ LOGIN_OTPS : "email codes"

  USERS { uuid id PK; string email UK; string password_hash; string diet; string[] allergens; int default_budget; bool budget_set; string city; string address; string pincode; string phone; float latitude; float longitude; bool is_eval_user }
  RESTAURANTS { string id PK "R001"; string city; string cuisine; text description "untrusted"; bool description_flagged; bool is_open }
  DISHES { string id PK "D0001"; string restaurant_id FK; string veg_type; bool jain_friendly; int spice_level; string[] allergens; int price }
  CARTS { uuid id PK; uuid user_id FK; bool is_active "partial UQ: one active per user"; string restaurant_id; int version; int request_budget; string[] request_allergens; string request_diet; string coupon_code; int tip_amount; string cooking_note; timestamptz scheduled_for }
  CART_ITEMS { uuid id PK; uuid cart_id FK; string dish_id FK; int quantity "UQ(cart_id,dish_id)" }
  ORDER_CONFIRMATIONS { string id PK "cnf_…"; uuid user_id; uuid cart_id; int cart_version; string cart_hash; string profile_hash; int total_amount; timestamptz expires_at; timestamptz consumed_at; timestamptz invalidated_at }
  ORDERS { uuid id PK; uuid user_id FK; string confirmation_id UK; string status; int total_amount; int discount_amount; int tip_amount; string cooking_note; int estimated_delivery_minutes; string delivery_address; string contact_phone; string delivery_pincode }
  ORDER_ITEMS { uuid id PK; string dish_name; int unit_price; string[] allergens_snapshot; string veg_type_snapshot }
  SAVED_ADDRESSES { uuid id PK; uuid user_id FK; string label "Home/Work/custom"; string city; string house; string area; string pincode; string phone; float latitude; float longitude; string location_source "gps/address/pincode" }
  LOGIN_OTPS { uuid id PK; uuid user_id FK "null at signup"; string email; string purpose "login/signup/reset"; string code_hash "HMAC"; timestamptz expires_at; int attempts; timestamptz consumed_at }
```

Money is stored as integer rupees. Every dataset price and the delivery fee are whole rupees, so the arithmetic is exact; no floats are used. LangGraph's `checkpoints*` tables are created by `AsyncPostgresSaver.setup()` and excluded from Alembic.

## 3. MCP request lifecycle

```mermaid
sequenceDiagram
  participant C as MCP client
  participant A as SDK BearerAuth middleware
  participant V as JWTTokenVerifier
  participant T as Tool (tools.py)
  participant S as Service layer
  C->>A: POST /mcp tools/call (Authorization: Bearer JWT)
  A->>V: verify_token(jwt)
  V-->>A: AccessToken(subject=user_id) or None, then 401
  A->>T: request.user = AuthenticatedUser
  T->>T: user_id_from_context(ctx), never from arguments
  T->>S: service(db, user, args) in worker thread
  S-->>T: dict or TwiggyError
  T-->>C: structuredContent (typed outputSchema) or isError + {"code","message"}
```

Stateless mode means a fresh transport per request. There is no session-level identity to confuse.

## 4. Genie workflow

```mermaid
flowchart TD
  START([user message or button]) --> L[load_context<br/>extract constraints deterministically<br/>merge tighten-only]
  L -->|pending preview AND pure approval / Confirm| AP[approve]
  L -->|pending preview AND pure 'no' / Not now| RJ[reject]
  L -->|anything else<br/>clears pending preview| AG[agent: LLM with 7 MCP tools<br/>no place_order]
  AG -->|tool calls| TL[tools: MCP calls<br/>inject stated constraints<br/>emit trace events]
  TL --> AG
  AG -->|final answer or clarifying question| END([end turn])
  AP -->|">₹2,000 or > default budget, first yes"| ASK[ask again] --> END
  AP -->|otherwise| PO[place_order via MCP] --> END
  RJ --> END
```

**Ask versus act.** The prompt tells the model to ask exactly one question when no food type can be inferred or when a reference ("make it two") has nothing to resolve against. Otherwise it acts: search, add, preview. The code guarantees what the prompt can't: ordering needs a separate approval turn, constraints are injected into every cart and search call, and the server enforces them anyway.

## 5. Order confirmation sequence

```mermaid
sequenceDiagram
  actor U as User
  participant G as Genie graph
  participant M as MCP /mcp
  participant O as order_service
  U->>G: "spicy veg under 300, no peanuts"
  G->>M: search_restaurants (diet=veg, allergens=[peanut], max_price=270)
  G->>M: add_to_cart (max_cart_total=300, avoid_allergens=[peanut])
  G->>M: preview_order
  M->>O: lock cart, revalidate, issue cnf_x (5 min, bound to cart v3 and hash)
  G-->>U: preview card, "reply yes"
  Note over G: turn ends, pending_confirmation is checkpointed
  U->>G: "yes" (next message) or Confirm button
  G->>M: place_order(cnf_x)
  M->>O: lock cnf and cart, check owner, expiry, unused, version, hash, profile, total, safety, acks
  O-->>M: order PLACED, cnf consumed, cart cleared (one transaction)
  G-->>U: "Order placed", live tracking
```

## 6. Auth flow
Signup/login → bcrypt verify → JWT (HS256, `sub`, `iss`, `aud`, `exp`). The same JWT is the REST bearer and the MCP bearer. `POST /api/eval/token` creates a fresh `is_eval_user` at the city centre and returns a 24 h token. Genie forwards the user's own token to `/mcp`. It is kept only in the per-turn runtime context, never in graph state or prompts.

## 7. Guardrail architecture
`guardrail_service.effective_constraints(user, cart)` = profile ∪ cart request constraints (tighten-only). `dish_violations()` is the single rule function, used by search (filter), menu (filter/mark), add_to_cart (reject), preview and place (revalidate). Budget: request budget is a hard limit on the cart total; default budget and ₹2,000 need acknowledgement flags. Injection: allowlisted serializers, flagging, and no LLM path to sensitive actions.

## 8. Order lifecycle

```mermaid
stateDiagram-v2
  [*] --> PLACED
  PLACED --> ACCEPTED: 10% of ETA
  ACCEPTED --> PREPARING: 20%
  PREPARING --> OUT_FOR_DELIVERY: 60%
  OUT_FOR_DELIVERY --> DELIVERED: 100%
  PLACED --> CANCELLED
  ACCEPTED --> CANCELLED
  PREPARING --> CANCELLED
  DELIVERED --> [*]
  CANCELLED --> [*]
```
The status is derived from `placed_at` and the ETA on every read (`simulator_service.refresh_status`). Missing events are written idempotently. It needs no workers, survives restarts and never moves backwards. `ORDER_SIMULATION_SPEED` compresses time (20× by default).

**ETA** = max prep minutes of the cart + ⌈haversine_km × 1.2 / 20 km/h × 60⌉. The same function is used in search, menu, cart, preview and order.

## 9. Streaming
Chat: `POST /api/chat/stream` returns SSE. Graph nodes push events into an asyncio queue: `message_start, token, tool_start, tool_result, cart_updated, confirmation_required, order_placed, order_status, error, done`. Tokens come from `ChatOpenAI.astream`. Tool events come from real MCP calls, with durations. Order tracking: `GET /api/orders/{id}/stream` pushes on each status change. The frontend reads both with `fetch` streaming, because EventSource can't send auth headers.

## 10. Evaluation
`evals/run_evals.py` → fresh eval user per intent → `/api/chat` turn 1 → check that no order exists → a separate "yes" turn only if a preview is pending (a second "yes" if Genie asks again) → read the server cart and orders → `assertions.py` judges against the original dataset. Metrics: success, violations, tool calls, latency (avg/p95), tokens and cost.

## 11. Deployment
Live: **AWS EC2** (Ubuntu 24.04, Sydney) runs one `uvicorn` process (FastAPI + MCP + Genie) as a systemd service, with **Caddy** in front for automatic HTTPS, serving the React build and proxying `/api`, `/mcp`, `/health` (streaming unbuffered). The database is **Supabase Postgres** in the same region, through the session pooler with small connection pools. Genie reaches the MCP server at `http://127.0.0.1:8000/mcp` on the same machine. `deploy/ec2/setup.sh` and `update.sh` reproduce it; see `docs/DEPLOYMENT.md`.

## 12. Decisions and trade-offs

| Decision | Why | Trade-off |
|---|---|---|
| **FastAPI** | Async, Pydantic validation, OpenAPI docs, easy to mount the MCP ASGI app | Sync SQLAlchemy runs in threads |
| **PostgreSQL** | Transactions and row locks for the order flow, arrays for allergens, LangGraph checkpointer | Needs a hosted DB |
| **MCP** | One standard tool interface for *any* assistant and for Genie. The guardrails live behind it, so every client gets them | Extra hop for Genie (same process, about 5–20 ms per call) |
| **LangGraph** | Explicit state machine: deterministic routing for approval, bounded loops, persistent checkpoints | More structure than a plain agent loop |
| **LangChain** | Model abstraction, tool binding, `langchain-mcp-adapters` to turn MCP schemas into tools | Dependency weight |
| **React + Vite** | Fast dev and build, simple static deployment | n/a |
| **Confirmation ids in code** | Prompts can be ignored or injected. A server-side, single-use, cart-bound ticket can't be | External clients must still ask their user |
| **Deterministic guardrails** | Safety must not depend on model mood. Rules are testable | Regex constraint extraction covers common phrasings, not every phrasing (the server still enforces profile rules) |
| **No RAG / vector DB** | The catalogue is small, structured and filterable. Exact SQL filters beat semantic retrieval for "no peanuts under ₹300" | Free-text "something light" relies on the LLM picking from real results |
| **Stateless MCP** | Per-request auth, restart-safe, horizontal scaling | No server-initiated notifications over MCP |

## 13. Known limitations
- Allergen data is as listed in the menu. There's no cross-contamination guarantee.
- Each cart holds one restaurant (a user can keep up to 3 carts; agents and MCP always act on the active one).
- `open_hours` is informational; `is_open` is authoritative (per brief).
- The rate limiter is in-memory.
- Constraint extraction is English and Hinglish regex; novel phrasings fall back to the LLM, and the profile rules are still enforced.
- Delivery tracking is simulated.
