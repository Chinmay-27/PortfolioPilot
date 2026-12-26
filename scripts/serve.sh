#!/bin/zsh
# Runs the production server on port 3000. Kept alive by launchd (com.portfoliopilot.server).
# Builds first if there's no production build yet. Logs to data/logs/server.log.

set -u
APP_DIR="${0:A:h:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
cd "$APP_DIR" || exit 1

if [[ ! -f .next/BUILD_ID ]]; then
  echo "=== $(TZ=Asia/Kolkata date '+%Y-%m-%d %H:%M:%S IST') no production build; building"
  npm run build || exit 1
fi
# Only this Mac can reach it. Next listens on every network interface by default, which would put
# the portfolio (and buttons that run Claude) on any Wi-Fi network the Mac joins.
exec npm run start -- --port 3000 --hostname 127.0.0.1
