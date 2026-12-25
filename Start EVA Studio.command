#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

# Ensure Homebrew & user-installed Node/FFmpeg are on PATH when double-clicked from Finder
NVM_BIN=""
if [ -d "$HOME/.nvm/versions/node" ]; then
  LATEST_NVM="$(ls -1 "$HOME/.nvm/versions/node" 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "${LATEST_NVM}" ] && [ -d "$HOME/.nvm/versions/node/${LATEST_NVM}/bin" ]; then
    NVM_BIN="$HOME/.nvm/versions/node/${LATEST_NVM}/bin:"
  fi
fi
export PATH="/opt/homebrew/bin:/usr/local/bin:${NVM_BIN}$PATH"

PORT="${PORT:-4000}"
if ! [[ "${PORT}" =~ ^[0-9]+$ ]]; then
  PORT="4000"
fi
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

NODE_MAJOR="$(node -p 'parseInt(process.versions.node.split(".")[0], 10)' 2>/dev/null || echo 0)"
if ! [[ "${NODE_MAJOR}" =~ ^[0-9]+$ ]] || [ "${NODE_MAJOR}" -lt 20 ]; then
  echo "[ERROR] Node.js 20+ is required (found $(node -v 2>/dev/null || echo unknown))."
  echo "Upgrade via Homebrew:  brew upgrade node"
  echo ""
  read -r -n 1 -s -p "Press any key to close..."
  echo ""
  exit 1
fi

if ! command -v ffmpeg >/dev/null 2>&1 || ! command -v ffprobe >/dev/null 2>&1; then
  echo "[ERROR] FFmpeg (and ffprobe) is not installed."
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

# If EVA Studio is already running on this port, just open the browser cleanly (bypassing system proxies!)
if curl --noproxy '*' -fsS "${URL}/api/themes" >/dev/null 2>&1; then
  echo "[INFO] EVA Telemetry Studio is already running at ${URL}"
  open "${URL}"
  exit 0
fi

# Open browser automatically once the local server begins listening
(
  for _ in $(seq 1 60); do
    if curl --noproxy '*' -fsS "${URL}/api/themes" >/dev/null 2>&1; then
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
