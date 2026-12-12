#!/usr/bin/env bash
# Warm iOS Simulator gate (Mac rig). Single device/boot authority for OTA.
# 1) production-config Sign-in chrome → stamp expo/.ota-gate/<sha>.sim
# 2) seeded custom-token session (Auth+Firestore emulator) → inbox chrome (fail on blank/SafeMode hang)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

GATE_DIR="$ROOT/.ota-gate"
SHA="$(git rev-parse HEAD)"
BUNDLE="com.greatta1998.zenmessage"
PORT="${SIM_GATE_METRO_PORT:-8082}"
ARTIFACTS="${SIM_GATE_ARTIFACTS:-/tmp/zen-sim-gate}"
DEBUG_APP="${SIM_GATE_DEBUG_APP:-$HOME/Library/Developer/Xcode/DerivedData/ZenMessage-dpbcimuzhysiybcvaqeykzmvtrcu/Build/Products/Debug-iphonesimulator/ZenMessage.app}"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export PATH="$JAVA_HOME/bin:${HOME}/.maestro/bin:$PATH"

fail() { echo "sim:gate FAIL: $*" >&2; exit 1; }
log() { echo "sim:gate: $*"; }
[[ "$(uname -s)" == "Darwin" ]] || fail "requires macOS + iOS Simulator"
DEBUG_APP="$(node scripts/gate-cost.mjs --app)" || fail "simulator app unavailable (EAS cache; SIM_GATE_FORCE_LOCAL=1 to use a local build)"

mkdir -p "$GATE_DIR" "$ARTIFACTS"
START_TS=$(date +%s)

UDID="${SIM_UDID:-}"
if [[ -z "$UDID" ]]; then
  UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone/ && /Booted/ {print $2; exit}')"
  [[ -n "$UDID" ]] || UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone 1[567]/ && /Shutdown|Booted/ {print $2; exit}')"
fi
[[ -n "$UDID" ]] || fail "no iPhone Simulator found"
xcrun simctl boot "$UDID" 2>/dev/null || true
log "sim $UDID sha=$SHA"

# Debug / Release app must already exist for warm runs (SKIP_BUILD=1 default).
if ! xcrun simctl get_app_container "$UDID" "$BUNDLE" >/dev/null 2>&1; then
  [[ -d "$DEBUG_APP" ]] || fail "ZenMessage.app missing — build once (expo run:ios) or set SIM_GATE_DEBUG_APP"
  xcrun simctl install "$UDID" "$DEBUG_APP"
  log "installed Debug app"
fi

metro_up() { curl -sf "http://127.0.0.1:$PORT/status" >/dev/null 2>&1; }
start_metro() {
  local mode="$1" # prod|emu
  if metro_up; then
    # Restart if mode env may differ from a previous warm server.
    if [[ "${SIM_GATE_FORCE_METRO:-0}" == "1" ]] || [[ ! -f "$ARTIFACTS/metro-$PORT.mode" ]] || [[ "$(cat "$ARTIFACTS/metro-$PORT.mode")" != "$mode" ]]; then
      if [[ -f "$ARTIFACTS/metro-$PORT.pid" ]]; then kill "$(cat "$ARTIFACTS/metro-$PORT.pid")" 2>/dev/null || true; fi
      # Also kill whatever holds the port.
      lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | xargs kill 2>/dev/null || true
      sleep 1
    else
      log "metro :$PORT warm ($mode)"; return
    fi
  fi
  log "starting metro :$PORT mode=$mode"
  if [[ "$mode" == "emu" ]]; then
    EXPO_PUBLIC_FIREBASE_EMULATOR=1 npx expo start --dev-client --port "$PORT" >"$ARTIFACTS/metro-$PORT.log" 2>&1 &
  else
    env -u EXPO_PUBLIC_FIREBASE_EMULATOR npx expo start --dev-client --port "$PORT" >"$ARTIFACTS/metro-$PORT.log" 2>&1 &
  fi
  echo $! >"$ARTIFACTS/metro-$PORT.pid"
  echo "$mode" >"$ARTIFACTS/metro-$PORT.mode"
  for _ in $(seq 1 60); do metro_up && break; sleep 1; done
  metro_up || fail "metro did not come up on :$PORT (see $ARTIFACTS/metro-$PORT.log)"
}

maestro_flow() {
  local name="$1"
  local yaml="$2"
  local shot="$ARTIFACTS/$name.png"
  local flow="$ARTIFACTS/$name.yaml"
  printf '%s\n' "$yaml" >"$flow"
  maestro --device "$UDID" test "$flow" || {
    xcrun simctl io "$UDID" screenshot "$shot" 2>/dev/null || true
    fail "$name UI assert failed — $shot"
  }
  xcrun simctl io "$UDID" screenshot "$shot"
  # Blank BootPhase paper ≈ uniform gray, almost no chrome.
  python3 - "$shot" <<'PY' || fail "blank-screen heuristic ($1)"
import sys
try:
    from PIL import Image
except ImportError:
    raise SystemExit(0)
im = Image.open(sys.argv[1]).convert("RGB")
w, h = im.size
crop = im.crop((0, int(h * 0.12), w, int(h * 0.88)))
px = list(crop.getdata())
n = len(px) or 1
paper = sum(1 for r, g, b in px if abs(r - g) < 12 and abs(g - b) < 12 and 180 <= r <= 235)
dark = sum(1 for r, g, b in px if r < 40 and g < 40 and b < 40)
color = sum(1 for r, g, b in px if max(r, g, b) - min(r, g, b) > 40)
if paper / n > 0.92 and dark / n < 0.01 and color / n < 0.002:
    raise SystemExit(1)
print(f"{sys.argv[1]} paper={paper/n:.1%} dark={dark/n:.1%} color={color/n:.1%}")
PY
}

command -v maestro >/dev/null 2>&1 || fail "maestro not installed"

# --- Phase A: production-config Sign-in chrome (stamp) ---
# Clear prior Auth/harness so leftover emu sessions cannot skip login.
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
xcrun simctl uninstall "$UDID" "$BUNDLE" 2>/dev/null || true
xcrun simctl install "$UDID" "$DEBUG_APP"
xcrun simctl privacy "$UDID" grant notifications "$BUNDLE" 2>/dev/null || true
start_metro prod
xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null
maestro_flow "sim-gate-prod" "$(cat <<YAML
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
    timeout: 30000
- assertVisible: "Sign in with Apple"
- assertNotVisible: "Couldn't load"
YAML
)"
printf 'ok %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$GATE_DIR/$SHA.sim"
log "phase A PASS — wrote .ota-gate/$SHA.sim"

# --- Phase B: seeded signed-in session (blank-page repro path) ---
# Leftover Auth + inbox snapshot hang was the phone blank; prove inbox renders with harness token.
export FIRESTORE_EMULATOR_HOST="${FIRESTORE_EMULATOR_HOST:-127.0.0.1:8080}"
export FIREBASE_AUTH_EMULATOR_HOST="${FIREBASE_AUTH_EMULATOR_HOST:-127.0.0.1:9099}"
export FIREBASE_STORAGE_EMULATOR_HOST="${FIREBASE_STORAGE_EMULATOR_HOST:-127.0.0.1:9199}"
export GCLOUD_PROJECT="${GCLOUD_PROJECT:-project-z-e00fd}"
storage_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://${FIREBASE_STORAGE_EMULATOR_HOST}/" || true)"
[[ "$storage_code" != "000" && -n "$storage_code" ]] || fail "Storage emulator not running on $FIREBASE_STORAGE_EMULATOR_HOST — start auth,firestore,storage with repo storage.rules"
node --input-type=module -e 'const a=process.env.FIREBASE_AUTH_EMULATOR_HOST,s=process.env.FIREBASE_STORAGE_EMULATOR_HOST,p=process.env.GCLOUD_PROJECT;const u=await (await fetch(`http://${a}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`,{method:"POST",headers:{"Content-Type":"application/json"},body:"{\"returnSecureToken\":true}"})).json();const start=await fetch(`http://${s}/v0/b/${p}.appspot.com/o?name=${encodeURIComponent(`media/${u.localId}/gate-probe-p.jpg`)}`,{method:"POST",headers:{Authorization:`Firebase ${u.idToken}`,"Content-Type":"application/json","X-Goog-Upload-Protocol":"resumable","X-Goog-Upload-Command":"start","X-Goog-Upload-Header-Content-Type":"image/jpeg"},body:JSON.stringify({contentType:"image/jpeg"})});const put=start.headers.get("x-goog-upload-url");const r=put?await fetch(put,{method:"POST",headers:{"X-Goog-Upload-Command":"upload, finalize","X-Goog-Upload-Offset":"0","Content-Type":"image/jpeg"},body:Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/aAAgBAQABPxA=","base64")}):start;if(!r.ok){console.error(r.status,await r.text());process.exit(1)}' || fail "Storage emulator rejected an owner image upload"
start_metro emu
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null
sleep 2
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
node scripts/seed-sim-friends.mjs || fail "seed-sim-friends failed (need Auth+Firestore+Storage emulators on $FIRESTORE_EMULATOR_HOST / $FIREBASE_AUTH_EMULATOR_HOST / $FIREBASE_STORAGE_EMULATOR_HOST)"
log "seeded harness"
xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null
maestro_flow "sim-gate-seeded" "$(cat <<YAML
appId: $BUNDLE
---
- launchApp
- runFlow:
    when:
      visible: "Open"
    commands:
      - tapOn: "Open"
- extendedWaitUntil:
    visible: "new contact"
    timeout: 45000
- assertVisible: "notified by any message"
- assertNotVisible: "Couldn't load"
- assertNotVisible: "Sign in with Google"
YAML
)"
log "phase B PASS — seeded inbox chrome"

ELAPSED=$(( $(date +%s) - START_TS ))
echo "sim:gate PASS sha=$SHA in ${ELAPSED}s (wrote .ota-gate/$SHA.sim)"
echo "SIM_GATE_SECONDS=$ELAPSED"
[[ "$ELAPSED" -le 180 ]] || log "WARN: over 3-minute target (${ELAPSED}s); keep Metro/sim warm"
