# Deployment

Live setup: **AWS EC2** (Ubuntu 24.04, Sydney `ap-southeast-2`) running the API, MCP server, Genie and the web app,
with **Supabase** Postgres in the same region. Caddy serves HTTPS automatically.

Live: https://13-54-150-103.sslip.io (MCP: `/mcp`). `sslip.io` is a free DNS name that maps to the server's Elastic
IP, so Let's Encrypt can issue a certificate without buying a domain. To use your own domain, point it at the
Elastic IP and run `bash deploy/ec2/setup.sh your.domain`.

## 1. Database (Supabase)
1. New project in the same region as the EC2 server, Data API off, password of letters and digits.
2. Connect -> Direct -> Method **Session pooler** (IPv4) and copy the URI.
3. Convert it: `postgresql+psycopg://postgres.<ref>:<password>@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require`
   The app keeps few connections (`DB_POOL_SIZE=5`, `DB_MAX_OVERFLOW=5`, agent checkpointer 3) to stay under the
   free pooler's limit.

## 2. Server (EC2)
1. Launch Ubuntu Server 24.04 LTS (t3.small or t3.micro), 20 GB gp3, a key pair, and a security group allowing
   SSH from your IP plus HTTP and HTTPS from anywhere. Attach an Elastic IP.
2. SSH in and run:
   ```bash
   git clone https://github.com/sumonabhowmick/twiggy-genie.git twiggy && cd twiggy
   nano backend/.env           # same keys as backend/.env.example; DATABASE_URL = the Supabase URI
   bash deploy/ec2/setup.sh    # or: bash deploy/ec2/setup.sh your.domain
   ```
   `setup.sh` installs Python, Node 22 and Caddy, adds swap on small instances, sets the public URLs in
   `backend/.env`, runs migrations and the seed (120 restaurants, 3,000 dishes, the demo account), builds the
   frontend, starts the API as the `twiggy` systemd service on 127.0.0.1:8000 and configures Caddy
   (`deploy/ec2/Caddyfile`: React build plus a reverse proxy for `/api`, `/mcp`, `/health`, `/.well-known`, with
   streaming responses unbuffered).
3. Updates: `cd ~/twiggy && bash deploy/ec2/update.sh` (pull, dependencies, migrations, seed, build, restart).
   Logs: `journalctl -u twiggy -f`.

Genie talks to the MCP server at `MCP_SERVER_URL=http://127.0.0.1:8000/mcp` (same machine, over HTTP), so
"Genie uses MCP" holds in production too. One uvicorn worker: the rate limiter and live order streams are
in-process.

## 3. Verify
```bash
curl https://13-54-150-103.sslip.io/health
curl -X POST https://13-54-150-103.sslip.io/api/eval/token -H "Content-Type: application/json" -d '{"diet":"veg","allergens":[],"city":"Pune","budget":500}'
npx @modelcontextprotocol/inspector --cli https://13-54-150-103.sslip.io/mcp --transport http --header "Authorization: Bearer <token>" --method tools/list
python evals/run_evals.py --base-url https://13-54-150-103.sslip.io --tag deployed
```

## Alternative: Render
`render.yaml` still describes a Render blueprint (backend web service + static frontend) for any Postgres URL.
Use a paid instance: the free plan sleeps when idle and could make the hidden tests time out.
