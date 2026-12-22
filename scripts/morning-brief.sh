#!/bin/zsh
# Generates today's morning brief via the local app. Run by launchd at 08:20 and again at
# 08:35, 08:50 and 09:05: a later run does nothing if the brief is complete, retries the AI
# verdict if only that failed, and generates the brief if an earlier run was cut short
# (e.g. the Mac went back to sleep) or the saved one was made overnight, before the morning's
# cues were out. If the brief still isn't complete once no run is left, it posts a notification.
# Logs to data/logs/brief.log.

set -u
APP_DIR="${0:A:h:h}"
LOG_DIR="$APP_DIR/data/logs"
PORT=3000
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
source "$APP_DIR/scripts/ensure-server.sh"
source "$APP_DIR/scripts/notify.sh"

mkdir -p "$LOG_DIR"
exec >>"$LOG_DIR/brief.log" 2>&1
echo "=== $(TZ=Asia/Kolkata date '+%Y-%m-%d %H:%M:%S IST') morning brief"

# Judged when the run gives up, not when it starts: a run started in a brief background wake can
# stay paused while the Mac sleeps, and launchd skips the later times while it is still running.
# So once 09:05 has passed, no run is left to finish the job.
no_run_left() { (( $(TZ=Asia/Kolkata date +%H%M) >= 905 )); }

give_up() {
  echo "$(TZ=Asia/Kolkata date '+%H:%M:%S') $1"
  no_run_left && notify "Morning brief didn't finish" \
    "$1 The Mac may have been asleep (lid closed on battery). Open Brief to generate or retry it."
  exit 1
}

# launchd can start this during a few-second background wake; ask macOS to stay awake
# until the script exits. Holds on battery with the lid open; a closed lid on battery
# sleeps regardless, which is what the later runs are for.
caffeinate -i -s -w $$ &

TOKEN=$(grep -E '^BRIEF_TRIGGER_TOKEN=' "$APP_DIR/.env" | cut -d= -f2-)
if [[ -z "$TOKEN" ]]; then
  give_up "BRIEF_TRIGGER_TOKEN missing from .env."
fi

# Right after a wake the network can take a while to come back.
for i in {1..24}; do
  curl -s -o /dev/null -m 5 https://query1.finance.yahoo.com && break
  [[ $i == 24 ]] && give_up "No internet after 2 minutes."
  sleep 5
done

ensure_server || give_up "The app isn't running."
post() { curl -s -m 300 -X POST -H "x-brief-token: $TOKEN" "http://localhost:$PORT$1"; }
verdict_failed() { [[ "$1" != *'"ok":true'* || "$1" != *'"verdictError":null'* ]]; }

# Does nothing if today's brief is already complete.
result=$(post /api/brief/morning)
echo "$result"

for attempt in 1 2; do
  verdict_failed "$result" || break
  [[ "$result" == *'"date"'* ]] || break # brief itself failed; the next run starts over
  sleep 60
  echo "retrying verdict ($attempt)"
  result=$(post /api/brief/morning)
  echo "$result"
done

verdict_failed "$result" && give_up "Today's brief is incomplete."
exit 0
