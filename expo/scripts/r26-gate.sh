#!/usr/bin/env bash
# R26 — released native binary + candidate OTA cold-launch gate (device preferred).
# Env: R26_MODE=device|sim R26_UPDATE_ID=… R26_UDID=… R26_APP=…(sim)
#      R26_NATIVE_BUILD R26_EAS_BUILD_ID R26_ALIVE_SECS R26_LAUNCHES R26_REQUIRE_DEVICE
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
GATE_DIR="$ROOT/.ota-gate"
SHA="$(git rev-parse HEAD)"
BUNDLE="${R26_BUNDLE_ID:-com.greatta1998.zenmessage}"
MODE="${R26_MODE:-}"
NATIVE_BUILD="${R26_NATIVE_BUILD:-18}"
EAS_BUILD_ID="${R26_EAS_BUILD_ID:-}"
UPDATE_ID="${R26_UPDATE_ID:-}"
ALIVE="${R26_ALIVE_SECS:-15}"
LAUNCHES="${R26_LAUNCHES:-3}"
ARTIFACTS="${R26_ARTIFACTS:-/tmp/zen-r26-gate}"
fail() { echo "r26:gate FAIL: $*" >&2; exit 1; }
log() { echo "r26:gate: $*"; }

[[ "$(uname -s)" == "Darwin" ]] || fail "requires macOS (device tether or Simulator)"
[[ "$MODE" == "device" || "$MODE" == "sim" ]] || fail "set R26_MODE=device|sim"
[[ -n "$UPDATE_ID" ]] || fail "set R26_UPDATE_ID to candidate iOS update id (non-production channel)"
command -v maestro >/dev/null 2>&1 || fail "maestro not installed"
mkdir -p "$GATE_DIR" "$ARTIFACTS"

UDID="${R26_UDID:-}"
if [[ -z "$UDID" ]]; then
  if [[ "$MODE" == "sim" ]]; then
    UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone/ && /Booted/ {print $2; exit}')"
    [[ -n "$UDID" ]] || UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone 1[567]/ && /Shutdown|Booted/ {print $2; exit}')"
    [[ -n "$UDID" ]] || fail "no iPhone Simulator — set R26_UDID"
    xcrun simctl boot "$UDID" 2>/dev/null || true
  else
    fail "device mode requires R26_UDID of a tethered iPhone with TF build $NATIVE_BUILD installed"
  fi
fi
log "mode=$MODE udid=$UDID sha=$SHA nativeBuild=$NATIVE_BUILD update=$UPDATE_ID eas=$EAS_BUILD_ID"

BUILD="$NATIVE_BUILD"
if [[ "$MODE" == "sim" ]]; then
  APP="${R26_APP:-}"
  [[ -n "$APP" && -d "$APP" ]] || fail "sim mode needs R26_APP=/path/to/ZenMessage.app"
  if /usr/libexec/PlistBuddy -c 'Print :CFBundleSupportedPlatforms:0' "$APP/Info.plist" 2>/dev/null | grep -q 'iPhoneOS'; then
    fail "R26_APP is a device binary — use R26_MODE=device"
  fi
  BUILD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$APP/Info.plist" 2>/dev/null || true)"
  WORK="$ARTIFACTS/app-$SHA"
  rm -rf "$WORK"
  mkdir -p "$WORK"
  cp -R "$APP" "$WORK/ZenMessage.app"
  /usr/libexec/PlistBuddy -c "Set :EXUpdatesURL https://u.expo.dev/update/$UPDATE_ID" "$WORK/ZenMessage.app/Expo.plist" \
    || /usr/libexec/PlistBuddy -c "Add :EXUpdatesURL string https://u.expo.dev/update/$UPDATE_ID" "$WORK/ZenMessage.app/Expo.plist"
  xcrun simctl uninstall "$UDID" "$BUNDLE" 2>/dev/null || true
  xcrun simctl install "$UDID" "$WORK/ZenMessage.app"
else
  log "device: assuming $BUNDLE on $UDID is TF build $NATIVE_BUILD"
fi

for i in $(seq 1 "$LAUNCHES"); do
  log "cold launch $i/$LAUNCHES"
  if [[ "$MODE" == "sim" ]]; then
    xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
  else
    xcrun devicectl device process terminate --device "$UDID" --bundle-id "$BUNDLE" 2>/dev/null || true
  fi
  FLOW="$ARTIFACTS/r26-$i.yaml"
  SHOT="$ARTIFACTS/r26-$i.png"
  cat >"$FLOW" <<YAML
appId: $BUNDLE
---
- launchApp
- runFlow:
    when:
      visible: "Open"
    commands:
      - tapOn: "Open"
- extendedWaitUntil:
    visible: "Continue with Google"
    timeout: 45000
- assertVisible: "Continue with Apple"
- assertNotVisible: "Couldn't load"
YAML
  maestro --device "$UDID" test "$FLOW" || {
    if [[ "$MODE" == "sim" ]]; then xcrun simctl io "$UDID" screenshot "$SHOT" 2>/dev/null || true; fi
    fail "launch $i UI assert failed — expected Sign-in chrome ($SHOT)"
  }
  sleep "$ALIVE"
  log "launch $i survived ≥${ALIVE}s with Sign-in"
done

STAMP="$GATE_DIR/$SHA.r26"
{
  echo "ok $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "sha=$SHA"
  echo "mode=$MODE"
  echo "nativeBuild=${BUILD:-$NATIVE_BUILD}"
  echo "easBuildId=${EAS_BUILD_ID:-}"
  echo "updateId=$UPDATE_ID"
  echo "aliveSecs=$ALIVE"
  echo "launches=$LAUNCHES"
} >"$STAMP"
log "PASS wrote $STAMP"
cat "$STAMP"
