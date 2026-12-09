# Sourced by the scheduled scripts: makes sure the app answers on $PORT, starting the
# launchd server job if it doesn't. Returns non-zero if it still isn't up after 3 minutes.

ensure_server() {
  curl -s -o /dev/null -m 10 "http://localhost:$PORT/" && return 0
  echo "app not responding; starting com.portfoliopilot.server"
  launchctl kickstart "gui/$(id -u)/com.portfoliopilot.server" 2>&1 \
    || { echo "server job isn't installed; run scripts/install-jobs.sh"; return 1; }
  for _ in {1..90}; do
    curl -s -o /dev/null -m 5 "http://localhost:$PORT/" && return 0
    sleep 2
  done
  echo "app still not responding"
  return 1
}
