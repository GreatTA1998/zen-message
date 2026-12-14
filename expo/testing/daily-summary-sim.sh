#!/usr/bin/env bash
# Delivery leg of the daily-summary test (macOS + booted iPhone Simulator + app installed, JS bundle served).
# The handler test writes the exact Expo push messages it captured; each is delivered to the simulator as an APNs
# payload and Maestro asserts the banner the user would actually see. Usage: SIM_UDID=<udid> expo/testing/daily-summary-sim.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
UDID="${SIM_UDID:-booted}"; BUNDLE=com.greatta1998.zenmessage
OUT="${DAILY_SUMMARY_SHOTS:-$(mktemp -d)}"; mkdir -p "$OUT"
cd "$ROOT" && DAILY_SUMMARY_PAYLOAD_DIR="$OUT" node --test src/lib/dailySummary.test.js >/dev/null
xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null; sleep "${APP_SETTLE_SECONDS:-15}"
xcrun simctl privacy "$UDID" grant notifications "$BUNDLE" >/dev/null 2>&1 || true
for name in summary-with-messages summary-empty; do
  title="$(node -p "require('$OUT/$name.json').title")"; body="$(node -p "require('$OUT/$name.json').body")"
  EXPECT_TITLE="$title" EXPECT_BODY="$body" SHOT="$OUT/$name-banner" maestro --device "$UDID" test -e EXPECT_TITLE="$title" -e EXPECT_BODY="$body" -e SHOT="$OUT/$name-banner" "$ROOT/expo/testing/maestro/daily-summary-banner.yaml" &
  flow=$!; sleep "${MAESTRO_LEAD_SECONDS:-6}"
  xcrun simctl push "$UDID" "$BUNDLE" "$OUT/$name.apns"
  wait "$flow" || { echo "daily-summary-sim FAIL: banner '$body' not shown"; exit 1; }
  echo "daily-summary-sim PASS: $title / $body"
done
echo "screenshots: $OUT"
