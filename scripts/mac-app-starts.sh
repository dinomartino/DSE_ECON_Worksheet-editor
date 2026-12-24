#!/bin/bash
# Does the built Mac app start? (k-1066) Run by .github/workflows/release.yml only, after the
# build and while the release is still a draft. Exit 1 = it doesn't, so don't publish.
#
#   scripts/mac-app-starts.sh <folder holding exactly one .dmg>
#
# As a teacher would: mount the .dmg, copy the app out, open it. It must put a window on screen
# within WAIT_S and still be running, window open, SETTLE_S later. The window comes from Rust, so
# a blank page would pass: whether the page ran (it writes localStorage) is only a warning until
# one release has shown the file appears on GitHub's Macs. macOS bash is 3.2.
set -euo pipefail

WAIT_S=${WAIT_S:-90}      # the first start of the Intel build waits for Rosetta's translation
SETTLE_S=${SETTLE_S:-15}
APP='Econ Studio.app'
BINARY=econ-worksheet
DATA="$HOME/Library/WebKit/hk.econworksheet.desktop"

work=$(mktemp -d)
mnt="$work/dmg"
pid=''
cleanup() {
  [ -z "$pid" ] || kill "$pid" 2>/dev/null || true
  hdiutil detach "$mnt" -force >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "::error::The Mac app doesn't start: $1. Don't publish this release."
  echo '--- what the app printed'
  cat "$work/app.log" 2>/dev/null || true
  echo '--- crash reports'
  for report in "$HOME/Library/Logs/DiagnosticReports/$BINARY"*; do
    [ ! -f "$report" ] || head -c 6000 "$report"
  done
  exit 1
}

dmgs=("$1"/*.dmg)
if [ ${#dmgs[@]} -ne 1 ] || [ ! -f "${dmgs[0]}" ]; then fail "expected one .dmg in $1"; fi
mkdir "$mnt"
hdiutil attach -nobrowse -readonly -mountpoint "$mnt" "${dmgs[0]}" >/dev/null || fail 'the .dmg does not mount'
ditto "$mnt/$APP" "$work/$APP" || fail "no $APP in the .dmg"
exe="$work/$APP/Contents/MacOS/$BINARY"

# The Intel build on an Apple-silicon runner needs Rosetta (GitHub's image has it).
archs=$(lipo -archs "$exe")
if [ "$(uname -m)" = arm64 ] && [[ "$archs" != *arm64* ]] && ! arch -x86_64 /usr/bin/true 2>/dev/null; then
  softwareupdate --install-rosetta --agree-to-license || fail 'Rosetta could not be installed'
fi

# Prints how many real windows the process has on screen. Needs no screen-recording permission.
cat > "$work/windows.swift" <<'SWIFT'
import CoreGraphics
import Foundation
let pid = Int(CommandLine.arguments[1])!
let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
print(all.filter { w in
  let box = w[kCGWindowBounds as String] as? [String: Any]
  let width = (box?["Width"] as? NSNumber)?.doubleValue ?? 0
  let height = (box?["Height"] as? NSNumber)?.doubleValue ?? 0
  return (w[kCGWindowOwnerPID as String] as? NSNumber)?.intValue == pid
    && (w[kCGWindowLayer as String] as? NSNumber)?.intValue == 0 && width >= 600 && height >= 400
}.count)
SWIFT
swiftc -o "$work/windows" "$work/windows.swift"

touch "$work/app.log"
open -n --stdout "$work/app.log" --stderr "$work/app.log" "$work/$APP" || fail 'macOS refused to open it'

started=$SECONDS
windows=0
while [ "$windows" -eq 0 ]; do
  [ $((SECONDS - started)) -lt "$WAIT_S" ] || fail "no window after $WAIT_S s"
  sleep 1
  if [ -z "$pid" ]; then
    pid=$(pgrep -f "$exe" | head -1 || true)
    [ -n "$pid" ] || [ $((SECONDS - started)) -lt 20 ] || fail 'it closed at once, or never ran'
  else
    kill -0 "$pid" 2>/dev/null || fail "it quit after $((SECONDS - started)) s, before a window"
    windows=$("$work/windows" "$pid")
  fi
done
echo "Window on screen after $((SECONDS - started)) s."

sleep "$SETTLE_S"
kill -0 "$pid" 2>/dev/null || fail 'it opened a window, then quit'
[ "$("$work/windows" "$pid")" -gt 0 ] || fail 'its window closed by itself'
echo "Still running $SETTLE_S s later."

if [ -n "$(find "$DATA" -name '*localstorage*' 2>/dev/null | head -1)" ]; then
  echo 'The page ran: it saved to localStorage.'
else
  echo "::warning::The app's window opened, but nothing shows that its page ran. Open the .dmg on a Mac before publishing."
fi
