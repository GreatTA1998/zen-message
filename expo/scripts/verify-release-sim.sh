#!/usr/bin/env bash
# Mac Release smoke: 5× cold launch + add + send. Needs FIREBASE_SERVICE_ACCOUNT, Maestro, Java 17.
set -euo pipefail
cd "$(dirname "$0")/.."; BUNDLE=com.greatta1998.zenmessage
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"; export PATH="$JAVA_HOME/bin:${HOME}/.maestro/bin:$PATH"
export EXPO_USE_PRECOMPILED_MODULES=0
[[ -n "${FIREBASE_SERVICE_ACCOUNT:-}" ]] || { echo "FIREBASE_SERVICE_ACCOUNT required"; exit 1; }
UDID="${SIM_UDID:-$(xcrun simctl list devices available | awk -F '[()]' '/iPhone/ && /Shutdown|Booted/ {print $2; exit}')}"
[[ -n "$UDID" ]] || { echo "No iPhone simulator"; exit 1; }
xcrun simctl boot "$UDID" 2>/dev/null || true
[[ "${SKIP_BUILD:-0}" == 1 ]] || { [[ -d ios ]] || { npx expo prebuild --platform ios --no-install; (cd ios && pod install); }; npx expo run:ios --configuration Release --device "$UDID"; }
IPS="$HOME/Library/Logs/DiagnosticReports"
for i in 1 2 3 4 5; do
  before=$(find "$IPS" -name 'ZenMessage-*.ips' 2>/dev/null | wc -l)
  xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true; sleep 1
  xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null; sleep 8
  [[ $(find "$IPS" -name 'ZenMessage-*.ips' 2>/dev/null | wc -l) -eq $before ]] || { echo "FAIL crash on launch $i"; exit 1; }
done
node scripts/seed-sim-friends.mjs
ADD_ID=$(node --input-type=module -e '
import { readFileSync, writeFileSync } from "node:fs";
import { adminAuth, adminDb } from "../src/lib/admin.js";
import { PROFILE, USER, profileDoc, settingsDoc, normalizeId } from "../src/data/schema.js";
const p = new URL("./scripts/.sim-friends.json", import.meta.url);
const prior = JSON.parse(readFileSync(p, "utf8"));
const cId = normalizeId("7" + String(Date.now()).slice(-5));
const auth = adminAuth(), db = adminDb();
try { await auth.getUser(cId); } catch (e) { if (e?.code !== "auth/user-not-found") throw e; await auth.createUser({ uid: cId, displayName: "SimC" }); }
await db.doc(PROFILE + "/" + cId).set(profileDoc({ firstName: "SimC" }), { merge: true });
await db.doc(USER + "/" + cId).set(settingsDoc({ mode: "relaxed", onboarded: true, offsetMinutes: 0 }), { merge: true });
prior.c = { userId: cId }; writeFileSync(p, JSON.stringify(prior, null, 2));
process.stdout.write(cId);
')
[[ -n "$ADD_ID" ]] || { echo "FAIL no add id"; exit 1; }
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true; sleep 1
xcrun simctl launch "$UDID" "$BUNDLE"; sleep 6
FLOW=$(mktemp).yaml
cat >"$FLOW" <<YAML
appId: $BUNDLE
---
- extendedWaitUntil: { visible: "SimB", timeout: 30000 }
- tapOn: { id: "add-person" }
- tapOn: { id: "person-code" }
- inputText: "$ADD_ID"
- extendedWaitUntil: { visible: ".*SimC.*", timeout: 5000 }
- tapOn: { id: "add-code" }
- extendedWaitUntil: { visible: "SimC", timeout: 10000 }
- tapOn: "SimB"
- tapOn: { id: "intent-realtime" }
- tapOn: { id: "composer" }
- inputText: "release-smoke send"
- tapOn: { id: "send" }
- extendedWaitUntil: { visible: ".*release-smoke send.*|SimB", timeout: 15000 }
YAML
maestro --device "$UDID" test "$FLOW"
echo "OK Release smoke. Cleanup: node scripts/seed-sim-friends.mjs --cleanup"
