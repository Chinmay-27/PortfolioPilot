# Sourced by the scheduled scripts: notify TITLE MESSAGE shows a macOS notification.
# A Mac that is asleep shows it when it next wakes.

notify() {
  /usr/bin/osascript - "$1" "$2" <<'APPLESCRIPT'
on run argv
  display notification (item 2 of argv) with title (item 1 of argv) sound name "Glass"
end run
APPLESCRIPT
}
