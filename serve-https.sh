#!/bin/sh
# Explicit launcher for Tibi Rocks Cloudflare HTTPS tunnel
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
exec python3 "${SCRIPT_DIR}/scripts/serve.py" --mode tunnel "$@"
