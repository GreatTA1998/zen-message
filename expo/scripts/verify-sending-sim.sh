#!/usr/bin/env bash
# Real iOS Simulator UI check for stuck "Sending…" (throwaway A→B friends; never Elton's accounts).
# Requires: booted Simulator with Zen Message installed, Maestro + Java 17, network to Firestore.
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
- waitForAnimationToEnd:
    timeout: 12000
- takeScreenshot: sending-after-wait
YAML
maestro --device "$UDID" test "$FLOW"

AS="$(xcrun simctl get_app_container booted "$BUNDLE" data)/Library/Application Support/${BUNDLE}/RCTAsyncLocalStorage_V1"
echo "== outbox after send =="
python3 - <<PY
import json
m=json.load(open("${AS}/manifest.json"))
print(m.get("zen-message.outbox"))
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
    visible: ".*Sending…|.*Queued|.*Not sent|.*SimB.*"
    timeout: 20000
- takeScreenshot: sending-after-relaunch
YAML
maestro --device "$UDID" test "$FLOW2" || true

echo "Done. Look for UI 'Sending…' while disk outbox status is failed/queued — that is the stuck state."
echo "Cleanup throwaways: node scripts/seed-sim-friends.mjs --cleanup"
