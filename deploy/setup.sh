#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 server for the Taint Zero backend.
# Run it on the server, from the repo:   bash deploy/setup.sh <public-ip>  [domain]
#   bash deploy/setup.sh 34.93.10.20                -> agents.34-93-10-20.sslip.io, evidence..., bank...
#   bash deploy/setup.sh 34.93.10.20 example.com    -> agents.example.com, evidence.example.com, bank.example.com
# Before running it, put the three env files in place (see docs/DEPLOY_SERVER.md):
#   apps/agents/.env  apps/evidence/.env  apps/demo-bank/.env
# Safe to run again.
set -euo pipefail

IP="${1:?usage: bash deploy/setup.sh <public-ip> [domain]}"
DOMAIN="${2:-${IP//./-}.sslip.io}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"

step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

for f in apps/agents/.env apps/evidence/.env apps/demo-bank/.env; do
  [ -f "$f" ] || { echo "Missing $f. Copy the env files to the server first."; exit 1; }
done

step "System packages (Node 22, git, Caddy)"
sudo apt-get update -y
sudo apt-get install -y curl git debian-keyring debian-archive-keyring apt-transport-https gnupg
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -y && sudo apt-get install -y caddy
fi

step "Bun and pm2"
if ! command -v bun >/dev/null; then
  curl -fsSL https://bun.sh/install | bash
fi
export PATH="$HOME/.bun/bin:$PATH"
grep -q '.bun/bin' ~/.bashrc || echo 'export PATH="$HOME/.bun/bin:$PATH"' >> ~/.bashrc
command -v pm2 >/dev/null || sudo npm install -g pm2

step "Data folder (/var/data)"
sudo mkdir -p /var/data
sudo chown "$USER:$USER" /var/data

step "Dependencies"
bun install --frozen-lockfile

step "Start the services"
pm2 startOrReload deploy/ecosystem.config.cjs
pm2 save
sudo env PATH="$PATH" "$(command -v pm2)" startup systemd -u "$USER" --hp "$HOME" >/dev/null

step "HTTPS (Caddy)"
sudo tee /etc/caddy/Caddyfile >/dev/null <<CADDY
agents.$DOMAIN {
	reverse_proxy 127.0.0.1:4200
}
evidence.$DOMAIN {
	reverse_proxy 127.0.0.1:4000
}
bank.$DOMAIN {
	reverse_proxy 127.0.0.1:4100
}
CADDY
sudo systemctl reload caddy || sudo systemctl restart caddy

step "Done"
pm2 status
cat <<MSG

Your services (HTTPS certificates can take a minute on first visit):
  https://agents.$DOMAIN/health
  https://evidence.$DOMAIN/health
  https://bank.$DOMAIN/health

Logs:     pm2 logs
Restart:  pm2 restart all
MSG
