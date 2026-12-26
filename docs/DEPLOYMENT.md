# Deployment

Target: **Neon** (Postgres) + **Render** (backend web service + static frontend), via `render.yaml`.

## 1. Database (Neon)
1. Create a project at https://neon.tech and copy the connection string.
2. Convert it for SQLAlchemy/psycopg: `postgresql+psycopg://USER:PASSWORD@HOST/DB?sslmode=require`
   (URL-encode special characters in the password, e.g. `#` → `%23`).
3. Migrations and seed run automatically on deploy (`preDeployCommand`). Manually:
   ```bash
   cd backend && alembic upgrade head && python -m scripts.seed_data
   ```
   Expected output: `restaurants=120 dishes=3000`, 9 closed, 8 flagged injections.

## 2. Backend (Render)
New → Blueprint → select the repo. Set secrets:
`DATABASE_URL`, `OPENAI_API_KEY`, `PUBLIC_BASE_URL` (service URL), `MCP_SERVER_URL` (`<service URL>/mcp`), `FRONTEND_URL` (static site URL).

Genie talks to `MCP_SERVER_URL` over HTTP, which is the same deployment. This keeps "Genie uses MCP" literally true in production.

## 3. Frontend (Render static or Vercel)
Set `VITE_API_BASE_URL` to the backend URL. SPA rewrite `/* → /index.html` is in `render.yaml`. On Vercel: framework Vite, root `frontend`, same env var.

## 4. Verify
```bash
curl https://<api>/health
curl -X POST https://<api>/api/eval/token -H "Content-Type: application/json" -d '{"diet":"veg","allergens":[],"city":"Pune","budget":500}'
npx @modelcontextprotocol/inspector --cli https://<api>/mcp --transport http --header "Authorization: Bearer <token>" --method tools/list
python evals/run_evals.py --base-url https://<api> --limit 25 --tag deployed
```

## Hosting notes
- The Render **free** plan sleeps after ~15 min idle (cold start ~30–60 s) and could make the hidden tests time out. The brief requires uptime until 31 Jan, so `render.yaml` uses `starter` (paid). Neon's free tier suspends compute when idle, but it resumes in about 1 s, which is acceptable.
- Streaming (SSE) works on Render; `X-Accel-Buffering: no` is set.
- Single instance: the in-memory rate limiter is per process.
