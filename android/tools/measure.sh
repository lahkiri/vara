#!/usr/bin/env bash
# Measure VARA Mobile on a real phone (the acceptance phone is a Redmi A5, 3 GB) and write a report.
#
#   1. On the phone: Settings → About phone → tap "OS version"/"Build number" 7 times → Developer options →
#      USB debugging on. Connect it by USB and accept the prompt.
#   2. Pair the app with your computer once (docs/MOBILE.md) and leave notifications on.
#   3. ./android/tools/measure.sh path/to/vara-mobile.apk [minutes-for-battery, default 60]
#
# It records: the device, APK size, cold start (am start -W, 5 runs), memory (dumpsys meminfo: PSS/RSS with
# the session list open and with only the background service), and battery over the given minutes with the
# screen off and the inbox service connected (dumpsys batterystats, the app's estimated mAh).
# Nothing is sent anywhere: the report is a local Markdown file to paste into docs/MOBILE-MEASUREMENTS.md.
set -euo pipefail
APK="${1:?usage: measure.sh <apk> [battery-minutes]}"
MIN="${2:-60}"
PKG=io.github.lahkiri.vara.mobile
OUT="vara-mobile-measure-$(date +%Y%m%d-%H%M).md"
command -v adb >/dev/null || { echo "adb not found (Android platform-tools)"; exit 1; }
adb get-state >/dev/null || { echo "no phone connected"; exit 1; }

say() { echo "$*" | tee -a "$OUT"; }
: > "$OUT"
say "# VARA Mobile measurement"
say ""
say "- Date: $(date -u +%Y-%m-%dT%H:%MZ)"
say "- Phone: $(adb shell getprop ro.product.manufacturer | tr -d '\r') $(adb shell getprop ro.product.model | tr -d '\r'), Android $(adb shell getprop ro.build.version.release | tr -d '\r') (API $(adb shell getprop ro.build.version.sdk | tr -d '\r'))"
say "- RAM: $(adb shell cat /proc/meminfo | grep MemTotal | tr -s ' ' | cut -d' ' -f2) kB"
say "- APK: $(basename "$APK"), $(wc -c < "$APK") bytes"
say ""

adb install -r "$APK" >/dev/null
say "## Cold start (am start -W, ms)"
for i in 1 2 3 4 5; do
  adb shell am force-stop "$PKG"
  sleep 2
  t=$(adb shell am start -W -n "$PKG/.MainActivity" | grep -E "TotalTime" | tr -dc '0-9')
  say "- run $i: ${t} ms"
  sleep 3
done
say ""

say "## Memory with the session list open (dumpsys meminfo)"
sleep 5
adb shell dumpsys meminfo "$PKG" | grep -E "TOTAL PSS|TOTAL RSS|TOTAL:|Java Heap|Native Heap" | sed 's/^/    /' | tee -a "$OUT"
say ""

say "## Memory with only the background service (app closed)"
adb shell input keyevent KEYCODE_HOME
sleep 10
adb shell dumpsys meminfo "$PKG" | grep -E "TOTAL PSS|TOTAL RSS|TOTAL:" | sed 's/^/    /' | tee -a "$OUT" || say "    (process not running: notifications are off or the system stopped the service)"
say ""

say "## Battery: ${MIN} minutes, screen off, inbox connected"
echo "Unplug the USB cable is NOT needed, but charging hides battery use: this uses 'dumpsys battery unplug'."
adb shell dumpsys batterystats --reset >/dev/null
adb shell dumpsys battery unplug
adb shell input keyevent KEYCODE_SLEEP
echo "Waiting ${MIN} minutes…"
sleep $((MIN * 60))
adb shell input keyevent KEYCODE_WAKEUP
UID_=$(adb shell dumpsys package "$PKG" | grep -m1 -oE "userId=[0-9]+" | cut -d= -f2)
adb shell dumpsys batterystats --charged "$PKG" > batterystats-vara.txt || true
adb shell dumpsys battery reset
say "- App UID: $UID_"
grep -E "Uid u0a$((UID_ - 10000))|Estimated power use|Computed drain" batterystats-vara.txt | head -10 | sed 's/^/    /' | tee -a "$OUT" || true
say "- Full batterystats: batterystats-vara.txt"
say ""
say "## Notes"
say "- Is the battery saver for VARA on \"No restrictions\"? (yes/no): ____"
say "- Did a notification arrive with the screen off during the test? (yes/no): ____"
echo
echo "Report: $OUT"
