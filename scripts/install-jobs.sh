#!/bin/zsh
# Installs (or updates) PortfolioPilot's launchd jobs for this user:
#   com.portfoliopilot.server        production server on :3000, restarted if it stops
#   com.portfoliopilot.morning-brief brief on weekdays at 08:20, rechecked at 08:35, 08:50, 09:05
#   com.portfoliopilot.groww-reminder notification on weekdays at 07:45 if Groww needs today's approval
#   com.portfoliopilot.close-review  grading + notification on weekdays at 16:05
# Times are the Mac's local time (IST here). Safe to re-run.

set -eu
APP_DIR="${0:A:h:h}"
AGENTS="$HOME/Library/LaunchAgents"
LOGS="$APP_DIR/data/logs"
DOMAIN="gui/$(id -u)"
mkdir -p "$AGENTS" "$LOGS"
chmod +x "$APP_DIR"/scripts/*.sh

write_job() { # label, plist body (inside <dict>)
  cat >"$AGENTS/$1.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$1</string>
$2
</dict>
</plist>
PLIST
  plutil -lint "$AGENTS/$1.plist" >/dev/null
  launchctl bootout "$DOMAIN/$1" 2>/dev/null || true
  # bootout returns before a running job has stopped; bootstrapping too soon fails with error 5.
  for _ in {1..20}; do
    launchctl print "$DOMAIN/$1" >/dev/null 2>&1 || break
    sleep 0.5
  done
  launchctl bootstrap "$DOMAIN" "$AGENTS/$1.plist"
  echo "installed $1"
}

weekday_at() { # H:MM ... -> Monday..Friday calendar entries at each time
  local out="	<key>StartCalendarInterval</key>
	<array>" t
  for d in 1 2 3 4 5; do
    for t in "$@"; do
      out+="
		<dict><key>Weekday</key><integer>$d</integer><key>Hour</key><integer>${t%%:*}</integer><key>Minute</key><integer>$(( ${t##*:} ))</integer></dict>"
    done
  done
  print -r -- "$out
	</array>"
}

write_job com.portfoliopilot.server "	<key>ProgramArguments</key>
	<array><string>$APP_DIR/scripts/serve.sh</string></array>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<true/>
	<key>ThrottleInterval</key>
	<integer>30</integer>
	<key>StandardOutPath</key>
	<string>$LOGS/server.log</string>
	<key>StandardErrorPath</key>
	<string>$LOGS/server.log</string>"

write_job com.portfoliopilot.morning-brief "	<key>ProgramArguments</key>
	<array><string>$APP_DIR/scripts/morning-brief.sh</string></array>
$(weekday_at 8:20 8:35 8:50 9:05)"

write_job com.portfoliopilot.groww-reminder "	<key>ProgramArguments</key>
	<array><string>$APP_DIR/scripts/groww-reminder.sh</string></array>
$(weekday_at 7:45)"

write_job com.portfoliopilot.close-review "	<key>ProgramArguments</key>
	<array><string>$APP_DIR/scripts/close-review.sh</string></array>
$(weekday_at 16:05)"
