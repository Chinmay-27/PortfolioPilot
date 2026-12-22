#!/bin/zsh
# Grades today's brief after the market closes and shows the result as a notification.
# Run by launchd on weekdays at 16:05 IST. Logs to data/logs/review.log.

set -u
APP_DIR="${0:A:h:h}"
LOG_DIR="$APP_DIR/data/logs"
PORT=3000
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
source "$APP_DIR/scripts/ensure-server.sh"
source "$APP_DIR/scripts/notify.sh"

mkdir -p "$LOG_DIR"
exec >>"$LOG_DIR/review.log" 2>&1
echo "=== $(TZ=Asia/Kolkata date '+%Y-%m-%d %H:%M:%S IST') close review"

TOKEN=$(grep -E '^BRIEF_TRIGGER_TOKEN=' "$APP_DIR/.env" | cut -d= -f2-)
if [[ -z "$TOKEN" ]]; then
  echo "BRIEF_TRIGGER_TOKEN missing from .env"; exit 1
fi
if ! ensure_server; then
  notify "PortfolioPilot review failed" "The app isn't running. See data/logs/review.log."
  exit 1
fi

RESPONSE=$(curl -s -m 300 -X POST -H "x-brief-token: $TOKEN" "http://localhost:$PORT/api/brief/score")
echo "$RESPONSE"
SUMMARY=$(print -r -- "$RESPONSE" | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    try { const j = JSON.parse(s); console.log(j.ok ? j.summary : `Grading failed: ${j.error}`); }
    catch { console.log("Grading failed: unexpected response"); }
  });')
notify "How today's brief did" "$SUMMARY"
