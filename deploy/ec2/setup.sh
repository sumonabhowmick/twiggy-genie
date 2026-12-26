#!/usr/bin/env bash
# One-time setup of Twiggy Genie on a fresh Ubuntu 24.04 EC2 instance (database: Supabase).
#
#   git clone https://github.com/sumonabhowmick/twiggy-genie.git ~/twiggy && cd ~/twiggy
#   cp backend/.env.example backend/.env && nano backend/.env     # fill in (see docs/DEPLOY_EC2.md)
#   bash deploy/ec2/setup.sh [your-domain]                        # default: <public-ip>.sslip.io
#
# Result: FastAPI on 127.0.0.1:8000 (systemd), Caddy on 80/443 with automatic HTTPS, serving the React build and
# proxying /api, /mcp, /health and the MCP auth metadata to the backend.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$APP_DIR"

if [[ ! -f backend/.env ]]; then
  echo "backend/.env is missing. Create it first: cp backend/.env.example backend/.env (see docs/DEPLOY_EC2.md)"; exit 1
fi

# Public hostname: argument, else <ip-with-dashes>.sslip.io (a free wildcard DNS name, so Let's Encrypt works).
TOKEN=$(curl -s -X PUT "http://169.254.169.254/latest/api/token" -H "X-aws-ec2-metadata-token-ttl-seconds: 60" || true)
PUBLIC_IP=$(curl -s -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4 || curl -s https://checkip.amazonaws.com)
DOMAIN="${1:-${PUBLIC_IP//./-}.sslip.io}"
echo "==> Deploying for https://$DOMAIN"

echo "==> System packages"
sudo apt-get update -y
sudo apt-get install -y python3-venv python3-pip git curl debian-keyring debian-archive-keyring apt-transport-https gnupg
if ! command -v node >/dev/null || [[ "$(node -v | cut -c2- | cut -d. -f1)" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
  sudo apt-get update -y && sudo apt-get install -y caddy
fi

# Small instances: add swap so the frontend build doesn't run out of memory.
if [[ $(free -m | awk '/Mem:/ {print $2}') -lt 2500 && ! -f /swapfile ]]; then
  echo "==> Adding 2 GB swap"
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

echo "==> Public URLs in backend/.env"
set_env() { grep -q "^$1=" backend/.env && sed -i "s#^$1=.*#$1=$2#" backend/.env || echo "$1=$2" >> backend/.env; }
set_env PUBLIC_BASE_URL "https://$DOMAIN"
set_env FRONTEND_URL "https://$DOMAIN"
set_env MCP_SERVER_URL "http://127.0.0.1:8000/mcp"

bash deploy/ec2/update.sh --no-pull

echo "==> systemd service"
sed -e "s#__APP_DIR__#$APP_DIR#g" -e "s#__USER__#$USER#g" deploy/ec2/twiggy.service | sudo tee /etc/systemd/system/twiggy.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now twiggy
sudo systemctl restart twiggy

echo "==> Caddy (HTTPS)"
sed -e "s#__DOMAIN__#$DOMAIN#g" -e "s#__APP_DIR__#$APP_DIR#g" deploy/ec2/Caddyfile | sudo tee /etc/caddy/Caddyfile >/dev/null
chmod o+x "$HOME" "$APP_DIR" "$APP_DIR/frontend"   # let Caddy read the built site
sudo systemctl reload caddy || sudo systemctl restart caddy

echo "==> Waiting for the API"
for i in $(seq 1 30); do curl -sf http://127.0.0.1:8000/health >/dev/null && break; sleep 2; done
curl -s http://127.0.0.1:8000/health; echo
echo
echo "Done. Site: https://$DOMAIN   MCP: https://$DOMAIN/mcp   Test token: POST https://$DOMAIN/api/eval/token"
echo "(The first HTTPS request can take ~30 s while the certificate is issued.)"
