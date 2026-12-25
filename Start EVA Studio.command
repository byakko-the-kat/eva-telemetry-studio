#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

# Ensure Homebrew & user-installed Node/FFmpeg are on PATH when double-clicked from Finder
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/versions/node/$(ls -1 "$HOME/.nvm/versions/node" 2>/dev/null | tail -n 1)/bin:$PATH"

PORT="${PORT:-4000}"
URL="http://127.0.0.1:${PORT}"

echo "=================================================="
echo "  EVA Telemetry Studio // NERV Cockpit Launcher"
echo "=================================================="
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js 20+ is not installed."
  echo "Install via Homebrew:  brew install node"
  echo "Or download from:      https://nodejs.org/"
  echo ""
  read -r -n 1 -s -p "Press any key to close..."
  echo ""
  exit 1
fi

NODE_MAJOR="$(node -p 'parseInt(process.versions.node.split(".")[0], 10)')"
if [ "${NODE_MAJOR}" -lt 20 ]; then
  echo "[ERROR] Node.js 20+ is required (found $(node -v))."
  echo "Upgrade via Homebrew:  brew upgrade node"
  echo ""
  read -r -n 1 -s -p "Press any key to close..."
  echo ""
  exit 1
fi

if ! command -v ffmpeg >/dev/null 2>&1 || ! command -v ffprobe >/dev/null 2>&1; then
  echo "[ERROR] FFmpeg is not installed."
  echo "Install via Homebrew:  brew install ffmpeg"
  echo ""
  read -r -n 1 -s -p "Press any key to close..."
  echo ""
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[INFO] First-time setup: installing dependencies (npm install)..."
  npm install
  echo ""
fi

# If EVA Studio is already running on this port, just open the browser cleanly
if curl -fsS "${URL}/api/themes" >/dev/null 2>&1; then
  echo "[INFO] EVA Telemetry Studio is already running at ${URL}"
  open "${URL}"
  exit 0
fi

# Open browser automatically once the local server begins listening
(
  for _ in $(seq 1 30); do
    if curl -fsS "${URL}/api/themes" >/dev/null 2>&1; then
      open "${URL}"
      exit 0
    fi
    sleep 0.4
  done
) &

echo "[INFO] Starting EVA Telemetry Studio on ${URL}"
echo "[INFO] Close this window or press Ctrl+C to stop the server."
echo ""

PORT="${PORT}" exec node server.js
