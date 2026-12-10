#!/bin/zsh
# Generates today's morning brief via the local app. Run by launchd at 08:20 and again at
# 08:35, 08:50 and 09:05: a later run does nothing if the brief is complete, retries the AI
# verdict if only that failed, and generates the brief if an earlier run was cut short
# (e.g. the Mac went back to sleep). Logs to data/logs/brief.log.

set -u
APP_DIR="${0:A:h:h}"
LOG_DIR="$APP_DIR/data/logs"
PORT=3000
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
source "$APP_DIR/scripts/ensure-server.sh"

mkdir -p "$LOG_DIR"
exec >>"$LOG_DIR/brief.log" 2>&1
echo "=== $(TZ=Asia/Kolkata date '+%Y-%m-%d %H:%M:%S IST') morning brief"

# launchd can start this during a few-second background wake; ask macOS to stay awake
# until the script exits. Holds on battery with the lid open; a closed lid on battery
# sleeps regardless, which is what the later runs are for.
caffeinate -i -s -w $$ &

TOKEN=$(grep -E '^BRIEF_TRIGGER_TOKEN=' "$APP_DIR/.env" | cut -d= -f2-)
if [[ -z "$TOKEN" ]]; then
  echo "BRIEF_TRIGGER_TOKEN missing from .env"; exit 1
fi

# Right after a wake the network can take a while to come back.
for i in {1..24}; do
  curl -s -o /dev/null -m 5 https://query1.finance.yahoo.com && break
  [[ $i == 24 ]] && { echo "no internet after 2 minutes; leaving it to the next run"; exit 1; }
  sleep 5
done

ensure_server || exit 1
post() { curl -s -m 300 -X POST -H "x-brief-token: $TOKEN" "http://localhost:$PORT$1"; }
verdict_failed() { [[ "$1" != *'"ok":true'* || "$1" != *'"verdictError":null'* ]]; }

# Succeeds straight away if today's brief already has its verdict.
result=$(post /api/brief/verdict)
if [[ "$result" == *'No brief saved'* ]]; then
  result=$(post /api/brief)
fi
echo "$result"

for attempt in 1 2; do
  verdict_failed "$result" || break
  [[ "$result" == *'"date"'* ]] || break # brief itself failed; the next run starts over
  sleep 60
  echo "retrying verdict ($attempt)"
  result=$(post /api/brief/verdict)
  echo "$result"
done
