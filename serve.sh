#!/bin/sh
# Launcher for Tibi Rocks HTTPS server (Cloudflare tunnel default, --ssl for offline)
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
exec python3 "${SCRIPT_DIR}/scripts/serve.py" "$@"
