#!/bin/zsh
# Before the 08:20 brief: tries a Groww sync and, if today's API access isn't approved yet
# (it expires at 06:00 IST), posts a notification so the brief can use fresh holdings.
# Run by launchd on weekdays at 07:45 IST. Logs to data/logs/groww.log.

set -u
APP_DIR="${0:A:h:h}"
LOG_DIR="$APP_DIR/data/logs"
PORT=3000
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
source "$APP_DIR/scripts/ensure-server.sh"
source "$APP_DIR/scripts/notify.sh"

mkdir -p "$LOG_DIR"
exec >>"$LOG_DIR/groww.log" 2>&1
echo "=== $(TZ=Asia/Kolkata date '+%Y-%m-%d %H:%M:%S IST') Groww check"

TOKEN=$(grep -E '^BRIEF_TRIGGER_TOKEN=' "$APP_DIR/.env" | cut -d= -f2-)
if [[ -z "$TOKEN" ]]; then
  echo "BRIEF_TRIGGER_TOKEN missing from .env"; exit 1
fi
# A background wake may have no network; without it the check can't tell, so stay quiet.
curl -s -o /dev/null -m 10 https://groww.in || { echo "no internet"; exit 1; }
ensure_server || exit 1

RESPONSE=$(curl -s -m 60 -X POST -H "x-brief-token: $TOKEN" "http://127.0.0.1:$PORT/api/groww/check")
echo "$RESPONSE"
if [[ "$RESPONSE" == *'"synced":false'* ]]; then
  notify "Approve Groww for today's brief" \
    "Groww API access needs approving before the 08:20 brief: groww.in/trade-api/api-keys"
fi
