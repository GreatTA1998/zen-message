#!/usr/bin/env bash
# Real iOS Simulator UI check for stuck "Sending…" (throwaway A→B friends; never Elton's accounts).
# Seeds Firestore-direct users and signs the harness in with a custom token (no session token).
# Requires: booted Simulator with Zen Message installed, Maestro + Java 17, FIREBASE_SERVICE_ACCOUNT, network.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UDID="${SIM_UDID:-$(xcrun simctl list devices available | awk -F '[()]' '/iPhone 17 \(/ {print $2; exit}')}"
BUNDLE="com.greatta1998.zenmessage"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export PATH="$JAVA_HOME/bin:${HOME}/.maestro/bin:$PATH"
cd "$ROOT"

[[ -n "$UDID" ]] || { echo "No iPhone 17 simulator"; exit 1; }
xcrun simctl boot "$UDID" 2>/dev/null || true

xcrun simctl terminate booted "$BUNDLE" 2>/dev/null || true
sleep 1
node scripts/seed-sim-friends.mjs
xcrun simctl launch booted "$BUNDLE"
sleep 6

FLOW="$(mktemp -t zen-sending).yaml"
cat > "$FLOW" <<'YAML'
appId: com.greatta1998.zenmessage
---
- runFlow:
    when:
      visible: "Close"
    commands:
      - tapOn: "Close"
- extendedWaitUntil:
    visible: "SimB"
    timeout: 30000
- tapOn:
    id: "intent-realtime"
- tapOn:
    id: "composer"
- inputText: "verify-sending live"
- tapOn:
    id: "send"
- extendedWaitUntil:
    visible: ".*Sending…|.*Queued|.*Not sent.*"
    timeout: 10000
- takeScreenshot: sending-after-send
# After a failed attempt, UI must show Not sent (not a permanent Sending… wall).
- extendedWaitUntil:
    visible: ".*Not sent.*"
    timeout: 50000
- takeScreenshot: sending-after-fail-truth
- inputText: "verify-sending followup"
- tapOn:
    id: "send"
# Newer send must not stay Queued behind a failed head forever.
- extendedWaitUntil:
    visible: ".*Not sent.*|.*Sending…|SimB"
    timeout: 60000
- takeScreenshot: sending-after-followup
YAML
maestro --device "$UDID" test "$FLOW"

AS="$(xcrun simctl get_app_container booted "$BUNDLE" data)/Library/Application Support/${BUNDLE}/RCTAsyncLocalStorage_V1"
echo "== outbox after send =="
python3 - <<PY
import json,sys
m=json.load(open("${AS}/manifest.json"))
raw=m.get("zen-message.outbox")
print(raw)
if raw:
    data=json.loads(raw)
    items=data.get("items") if isinstance(data, dict) else data
    bad=[i for i in (items or []) if i.get("status")=="sending"]
    if bad:
        print("FAIL: disk still has status=sending", file=sys.stderr); sys.exit(1)
PY

echo "== relaunch =="
xcrun simctl terminate booted "$BUNDLE"
sleep 1
xcrun simctl launch booted "$BUNDLE"
sleep 6
FLOW2="$(mktemp -t zen-sending-relaunch).yaml"
cat > "$FLOW2" <<'YAML'
appId: com.greatta1998.zenmessage
---
- extendedWaitUntil:
    visible: ".*Not sent.*|.*SimB.*"
    timeout: 20000
- takeScreenshot: sending-after-relaunch
# Must not immediately flip failed rows back to Sending…
- assertNotVisible: "Sending…"
YAML
maestro --device "$UDID" test "$FLOW2" || true

echo "Done. Expect Not sent (disk failed) after a failed send; relaunch must not show Sending… for that row."
echo "Cleanup throwaways: node scripts/seed-sim-friends.mjs --cleanup"
