#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

echo "==> Installing Node dependencies for dhurandhar-socket-connections..."
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Please install Node.js 18+ or 20+ first."
  exit 1
fi

# mediasoup compiles native C++ worker binaries on Linux
if ! command -v make >/dev/null 2>&1 || ! command -v g++ >/dev/null 2>&1 || ! command -v python3 >/dev/null 2>&1; then
  echo "==> Installing build tools for mediasoup..."
  sudo apt-get update -y && sudo apt-get install -y build-essential python3
fi

npm install --omit=dev

if ! command -v pm2 >/dev/null 2>&1; then
  echo "==> Installing PM2 globally..."
  sudo npm install -g pm2
fi

echo "==> Starting dhurandhar-socket with PM2..."
pm2 delete dhurandhar-socket >/dev/null 2>&1 || true
pm2 start ecosystem.config.cjs
pm2 save

echo "==> Verifying local health endpoint..."
sleep 2
curl -fsS http://127.0.0.1:3001/health || true
echo ""
echo "==> Done! Now make sure Nginx/CloudPanel proxies https://dhurandhar-socket.sarsspl.com -> http://127.0.0.1:3001 (with WebSockets enabled)."
