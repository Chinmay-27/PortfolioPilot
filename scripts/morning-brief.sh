#!/bin/zsh
# Generates today's morning brief via the local app. Run by launchd before market open.
# Starts the server job if the app isn't running. Logs to data/logs/brief.log.

set -u
APP_DIR="${0:A:h:h}"
LOG_DIR="$APP_DIR/data/logs"
PORT=3000
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
source "$APP_DIR/scripts/ensure-server.sh"

mkdir -p "$LOG_DIR"
exec >>"$LOG_DIR/brief.log" 2>&1
echo "=== $(TZ=Asia/Kolkata date '+%Y-%m-%d %H:%M:%S IST') morning brief"

TOKEN=$(grep -E '^BRIEF_TRIGGER_TOKEN=' "$APP_DIR/.env" | cut -d= -f2-)
if [[ -z "$TOKEN" ]]; then
  echo "BRIEF_TRIGGER_TOKEN missing from .env"; exit 1
fi

ensure_server || exit 1
curl -s -m 600 -X POST -H "x-brief-token: $TOKEN" "http://localhost:$PORT/api/brief"
echo
