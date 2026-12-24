#!/usr/bin/env bash
# Release iOS Simulator smoke for Mac workers (not CI): 5× cold launch + P0 add + send.
# Requires Simulator, Maestro, Java 17+, FIREBASE_SERVICE_ACCOUNT. Env: SIM_UDID, SKIP_BUILD=1, JAVA_HOME.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; BUNDLE=com.greatta1998.zenmessage; UDID="${SIM_UDID:-}"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"; export PATH="$JAVA_HOME/bin:${HOME}/.maestro/bin:$PATH"
export EXPO_USE_PRECOMPILED_MODULES="${EXPO_USE_PRECOMPILED_MODULES:-0}"; cd "$ROOT"
[[ -n "${FIREBASE_SERVICE_ACCOUNT:-}" ]] || { echo "FIREBASE_SERVICE_ACCOUNT is required"; exit 1; }
[[ -n "$UDID" ]] || UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone 17 \(/ && /Shutdown|Booted/ {print $2; exit}')"
[[ -n "$UDID" ]] || { echo "No iPhone 17 simulator"; exit 1; }
xcrun simctl boot "$UDID" 2>/dev/null || true
if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  [[ -d ios ]] || { npx expo prebuild --platform ios --no-install; (cd ios && pod install); }
  npx expo run:ios --configuration Release --device "$UDID"
fi

IPS="$HOME/Library/Logs/DiagnosticReports"; list_ips() { find "$IPS" -name 'ZenMessage-*.ips' 2>/dev/null | sort || true; }
B=$(mktemp); A=$(mktemp); list_ips >"$B"
echo "== 5× Release cold launch =="
for i in 1 2 3 4 5; do
  xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true; sleep 1
  xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null; sleep 8
  list_ips >"$A"
  if ! diff -q "$B" "$A" >/dev/null; then echo "FAIL: new ZenMessage-*.ips on launch $i"; comm -13 "$B" "$A"; exit 1; fi
  echo "cold launch $i ok"
done
rm -f "$B" "$A"

echo "== seed + P0 add + send =="
node scripts/seed-sim-friends.mjs
ADD_ID="$(node --input-type=module <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs';
import { adminAuth, adminDb } from '../src/lib/admin.js';
import { PROFILE, USER, profileDoc, settingsDoc, normalizeId } from '../src/data/schema.js';
const p = new URL('./scripts/.sim-friends.json', import.meta.url);
const prior = JSON.parse(readFileSync(p, 'utf8'));
const cId = normalizeId(`7${Date.now().toString().slice(-5)}`);
const auth = adminAuth(), db = adminDb();
try { await auth.getUser(cId); } catch (e) { if (e?.code !== 'auth/user-not-found') throw e; await auth.createUser({ uid: cId, displayName: 'SimC' }); }
await db.doc(`${PROFILE}/${cId}`).set(profileDoc({ firstName: 'SimC' }), { merge: true });
await db.doc(`${USER}/${cId}`).set(settingsDoc({ mode: 'relaxed', onboarded: true, offsetMinutes: 0 }), { merge: true });
prior.c = { userId: cId };
writeFileSync(p, JSON.stringify(prior, null, 2));
process.stdout.write(cId);
NODE
)"
[[ -n "$ADD_ID" ]] || { echo "FAIL: no add id"; exit 1; }
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true; sleep 1
xcrun simctl launch "$UDID" "$BUNDLE"; sleep 6
FLOW=$(mktemp -t zen-release).yaml
cat >"$FLOW" <<YAML
appId: ${BUNDLE}
---
- runFlow:
    when: { visible: "Close" }
    commands: [{ tapOn: "Close" }]
- extendedWaitUntil: { visible: "SimB", timeout: 30000 }
- tapOn: { id: "add-person" }
- tapOn: { id: "person-code" }
- inputText: "${ADD_ID}"
- extendedWaitUntil: { visible: ".*SimC.*", timeout: 5000 }
- tapOn: { id: "add-code" }
- extendedWaitUntil: { visible: "SimC", timeout: 10000 }
- takeScreenshot: release-after-add
- tapOn: "SimB"
- tapOn: { id: "intent-realtime" }
- tapOn: { id: "composer" }
- inputText: "release-smoke send"
- tapOn: { id: "send" }
- extendedWaitUntil: { visible: ".*Sending…|.*Queued|.*Not sent.*|SimB|release-smoke send", timeout: 15000 }
- takeScreenshot: release-after-send
YAML
maestro --device "$UDID" test "$FLOW"
echo "OK: Release smoke (5× cold launch, add ${ADD_ID}, send). Cleanup: node scripts/seed-sim-friends.mjs --cleanup"
# SimC leftover: seed cleanup only removes A/B; delete C from .sim-friends.json if needed.
