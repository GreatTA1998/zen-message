#!/usr/bin/env bash
# Delivery leg of the daily-summary test (macOS + booted iPhone Simulator + app installed, JS bundle served).
# The handler test writes the exact Expo push messages it captured; each is delivered to the simulator as an APNs
# payload with "xcrun simctl push", the banner is screenshotted, and Vision OCR asserts the title and body the user
# would read (Maestro cannot see SpringBoard banners). Usage: SIM_UDID=<udid> expo/testing/daily-summary-sim.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
UDID="${SIM_UDID:-booted}"; BUNDLE=com.greatta1998.zenmessage
OUT="${DAILY_SUMMARY_SHOTS:-$(mktemp -d)}"; mkdir -p "$OUT"
cd "$ROOT" && DAILY_SUMMARY_PAYLOAD_DIR="$OUT" node --test src/lib/dailySummary.test.js >/dev/null
xcrun simctl privacy "$UDID" grant notifications "$BUNDLE" >/dev/null 2>&1 || true
xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
maestro --device "$UDID" test "$ROOT/expo/testing/maestro/launch.yaml" >/dev/null
for name in summary-with-messages summary-empty; do
  title="$(node -p "require('$OUT/$name.json').title")"; body="$(node -p "require('$OUT/$name.json').body")"
  xcrun simctl push "$UDID" "$BUNDLE" "$OUT/$name.apns" >/dev/null
  seen=""  # the banner appears 1-3 s after the push and lasts a few seconds: poll the screen until both lines are readable
  for _ in $(seq 1 16); do
    xcrun simctl io "$UDID" screenshot "$OUT/$name-banner.png" >/dev/null 2>&1
    text="$(swift "$ROOT/expo/testing/ocr.swift" "$OUT/$name-banner.png" 2>/dev/null)"
    if grep -qiF "$body" <<<"$text" && grep -qF "$title" <<<"$text"; then seen=1; break; fi
    sleep 0.5
  done
  [ -n "$seen" ] || { echo "daily-summary-sim FAIL: '$title' / '$body' never appeared ($OUT/$name-banner.png)"; echo "$text"; exit 1; }
  echo "daily-summary-sim PASS: $title / $body -> $OUT/$name-banner.png"
  sleep 6 # let the banner clear before the next payload
done
