#!/bin/zsh
# After changing the code: builds the production app and restarts the server job.

set -eu
APP_DIR="${0:A:h:h}"
cd "$APP_DIR"
npm run build
launchctl kickstart -k "gui/$(id -u)/com.portfoliopilot.server"
echo "Rebuilt and restarted. The app is back on http://localhost:3000 in a few seconds."
