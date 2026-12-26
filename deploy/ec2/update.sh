#!/usr/bin/env bash
# Pull the latest code and redeploy: dependencies, migrations, seed (idempotent), frontend build, restart.
#   bash deploy/ec2/update.sh
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$APP_DIR"
[[ "${1:-}" == "--no-pull" ]] || git pull --ff-only

echo "==> Backend"
cd backend
[[ -d .venv ]] || python3 -m venv .venv
.venv/bin/pip install -q --upgrade pip
.venv/bin/pip install -q -r requirements.txt
.venv/bin/alembic upgrade head
.venv/bin/python -m scripts.seed_data

echo "==> Frontend"
cd ../frontend
PUBLIC=$(grep -E '^PUBLIC_BASE_URL=' ../backend/.env | cut -d= -f2-)
echo "VITE_API_BASE_URL=${PUBLIC}" > .env.production.local
npm ci --no-audit --no-fund
npm run build

# (A file check, not `systemctl ... | grep -q`: with pipefail, grep -q closing the pipe early made that test fail.)
if [[ -f /etc/systemd/system/twiggy.service ]]; then
  echo "==> Restarting"
  sudo systemctl restart twiggy
fi
