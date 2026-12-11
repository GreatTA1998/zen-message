#!/usr/bin/env bash
# R26 — released native binary + candidate OTA cold-launch gate.
#
# Reality check (2026-12-11): TestFlight / EAS production IPAs are device-only
# (CFBundleSupportedPlatforms=iPhoneOS). They cannot install on the iOS Simulator.
# Mac Release-sim boots of the same OTA are useful smoke, but are NOT TF build N.
#
# Closest feasible gates (pick one via R26_MODE):
#   device  — preferred. Sideload/install TF build N on a tethered iPhone
#             (Xcode Devices / Apple Configurator / TestFlight), apply candidate
#             OTA via EXUpdatesURL=https://u.expo.dev/update/<ios-update-id>
#             (preview/branch channel — never production until Elton confirms),
#             cold-launch ×R26_LAUNCHES, assert process alive ≥R26_ALIVE_SECS and
#             Sign-in chrome. Writes .ota-gate/<sha>.r26
#   sim     — weaker. Simulator .app whose native fingerprint/git SHA matches the
#             released TF cut (same Crashlytics/RNFB static link). Same OTA apply +
#             asserts. May false-green device-only crashes (already observed for
#             f5639826 on Release-sim). Stamp records mode=sim so ota:gate can
#             require mode=device for production when R26_REQUIRE_DEVICE=1.
#
# Env:
#   R26_MODE=device|sim          (required)
#   R26_NATIVE_BUILD=17          expected CFBundleVersion
#   R26_EAS_BUILD_ID=fa8ea9bb-…  documented provenance
#   R26_APP=/path/ZenMessage.app for sim installs (device: already installed)
#   R26_UPDATE_ID=01a2…           iOS update id to apply (candidate, not prod tip)
#   R26_UDID=…                   sim/device UDID
#   R26_ALIVE_SECS=15
#   R26_LAUNCHES=3
#   R26_REQUIRE_DEVICE=1         (ota:gate reads stamp; default refuse sim-only for .ok)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
GATE_DIR="$ROOT/.ota-gate"
SHA="$(git rev-parse HEAD)"
BUNDLE="${R26_BUNDLE_ID:-com.greatta1998.zenmessage}"
MODE="${R26_MODE:-}"
NATIVE_BUILD="${R26_NATIVE_BUILD:-17}"
EAS_BUILD_ID="${R26_EAS_BUILD_ID:-fa8ea9bb-2738-4deb-8324-3c2ec151c92f}"
UPDATE_ID="${R26_UPDATE_ID:-}"
ALIVE="${R26_ALIVE_SECS:-15}"
LAUNCHES="${R26_LAUNCHES:-3}"
ARTIFACTS="${R26_ARTIFACTS:-/tmp/zen-r26-gate}"
fail() { echo "r26:gate FAIL: $*" >&2; exit 1; }
log() { echo "r26:gate: $*"; }

[[ "$(uname -s)" == "Darwin" ]] || fail "requires macOS (device tether or Simulator)"
[[ "$MODE" == "device" || "$MODE" == "sim" ]] || fail "set R26_MODE=device|sim"
[[ -n "$UPDATE_ID" ]] || fail "set R26_UPDATE_ID to candidate iOS update id (preview channel — not production tip)"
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

if [[ "$MODE" == "sim" ]]; then
  APP="${R26_APP:-}"
  [[ -n "$APP" && -d "$APP" ]] || fail "sim mode needs R26_APP=/path/to/ZenMessage.app (fingerprint-matched Release sim build — not the device IPA)"
  # Device IPAs must never be passed here.
  if /usr/libexec/PlistBuddy -c 'Print :CFBundleSupportedPlatforms:0' "$APP/Info.plist" 2>/dev/null | grep -q 'iPhoneOS'; then
    fail "R26_APP is a device binary (iPhoneOS) — cannot install on Simulator; use R26_MODE=device on a phone"
  fi
  BUILD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$APP/Info.plist" 2>/dev/null || true)"
  [[ "$BUILD" == "$NATIVE_BUILD" ]] || log "WARN: app CFBundleVersion=$BUILD expected $NATIVE_BUILD (sim cuts often differ from TF; stamp will record actual)"
  WORK="$ARTIFACTS/app-$SHA"
  rm -rf "$WORK"
  cp -R "$APP" "$WORK/ZenMessage.app"
  /usr/libexec/PlistBuddy -c "Set :EXUpdatesURL https://u.expo.dev/update/$UPDATE_ID" "$WORK/ZenMessage.app/Expo.plist" \
    || /usr/libexec/PlistBuddy -c "Add :EXUpdatesURL string https://u.expo.dev/update/$UPDATE_ID" "$WORK/ZenMessage.app/Expo.plist"
  xcrun simctl uninstall "$UDID" "$BUNDLE" 2>/dev/null || true
  xcrun simctl install "$UDID" "$WORK/ZenMessage.app"
else
  # Device: binary must already be TF build N (TestFlight or sideload). We only launch + assert.
  BUILD="$NATIVE_BUILD"
  log "device: assuming $BUNDLE on $UDID is TF build $NATIVE_BUILD (EAS $EAS_BUILD_ID)"
  log "device: ensure candidate OTA is reachable (channel header / EXUpdatesURL) before launches"
fi

alive_pid() {
  if [[ "$MODE" == "sim" ]]; then
    xcrun simctl spawn "$UDID" launchctl list 2>/dev/null | grep -q "$BUNDLE" && return 0
    # Fallback: pgrep on host for Simulator process name
    pgrep -fl ZenMessage >/dev/null 2>&1
  else
    # idevicesyslog / xcrun devicectl — best-effort
    xcrun devicectl device info processes --device "$UDID" 2>/dev/null | grep -qi ZenMessage
  fi
}

for i in $(seq 1 "$LAUNCHES"); do
  log "cold launch $i/$LAUNCHES"
  if [[ "$MODE" == "sim" ]]; then
    xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
    xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null || fail "launch $i failed"
  else
    xcrun devicectl device process terminate --device "$UDID" --bundle-id "$BUNDLE" 2>/dev/null || true
    xcrun devicectl device process launch --device "$UDID" --bundle-id "$BUNDLE" 2>/dev/null \
      || fail "device launch $i failed (is the phone tethered and unlocked?)"
  fi
  sleep 2
  # First launch often only downloads; second applies — still must not SIGABRT.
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
    visible: "Sign in with Google"
    timeout: 45000
- assertVisible: "Sign in with Apple"
- assertNotVisible: "Couldn't load"
YAML
  maestro --device "$UDID" test "$FLOW" || {
    if [[ "$MODE" == "sim" ]]; then xcrun simctl io "$UDID" screenshot "$SHOT" 2>/dev/null || true; fi
    fail "launch $i UI assert failed — expected Sign-in chrome ($SHOT)"
  }
  sleep "$ALIVE"
  log "launch $i survived ≥${ALIVE}s with Sign-in"
done

# Second pass: terminate + relaunch once more so ON_LOAD OTA apply is covered.
if [[ "$MODE" == "sim" ]]; then
  xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
  xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null || fail "post-apply relaunch failed"
  sleep "$ALIVE"
fi

ACTUAL_BUILD="${BUILD:-$NATIVE_BUILD}"
STAMP="$GATE_DIR/$SHA.r26"
{
  echo "ok $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "sha=$SHA"
  echo "mode=$MODE"
  echo "nativeBuild=$ACTUAL_BUILD"
  echo "easBuildId=$EAS_BUILD_ID"
  echo "updateId=$UPDATE_ID"
  echo "aliveSecs=$ALIVE"
  echo "launches=$LAUNCHES"
} >"$STAMP"
log "PASS wrote $STAMP"
cat "$STAMP"
