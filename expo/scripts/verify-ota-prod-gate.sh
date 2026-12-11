#!/usr/bin/env bash
# R19 gate: refuse production OTA until a production-config boot was proven.
# Hard rule: no `eas update --channel production` without SIM boot evidence.
#
# Usage:
#   ./scripts/verify-ota-prod-gate.sh              # static + unit checks (CI)
#   OTA_SIM_BOOT_OK=1 ./scripts/verify-ota-prod-gate.sh   # after Mac sim boot+login chrome
#   ./scripts/verify-ota-prod-gate.sh --require-sim        # fail closed without OTA_SIM_BOOT_OK
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
REQUIRE_SIM=0
[[ "${1:-}" == "--require-sim" ]] && REQUIRE_SIM=1

fail() { echo "R19 OTA gate FAIL: $*" >&2; exit 1; }

# Production config must not point at emulators or broken custom DNS.
rg -n "EXPO_PUBLIC_FIREBASE_EMULATOR\\s*=\\s*['\"]1['\"]" app.config.js app.json eas.json 2>/dev/null \
  && fail "EXPO_PUBLIC_FIREBASE_EMULATOR=1 must not be baked into app config" || true
rg -n "PROD_API_HOST\\s*=\\s*'https://zen-messenger\\.vercel\\.app'" src/data/host.js >/dev/null \
  || fail "PROD_API_HOST must be https://zen-messenger.vercel.app (R18)"
rg -n "zen-message\\.com" src/data/host.js | rg -v "NXDOMAIN|comment|/\\*" >/dev/null \
  && fail "host.js must not default to zen-message.com" || true
# R19 blank-boot hang: snapshot errors must not leave ready:false forever.
rg -n "ready: true, error" src/data/useSnapshot.js >/dev/null \
  || fail "useSnapshot must set ready:true on listener error"
rg -n "crashed: Boolean\\(inboxError\\)" App.js >/dev/null \
  || fail "App Session must map inboxError → BootPhase safe"
rg -n "phase === 'safe'" App.js >/dev/null || fail "App must render SafeMode for BootPhase safe"

node --test src/data/useSnapshot.test.js src/data/host.test.js src/boot.test.js

if [[ "$REQUIRE_SIM" == "1" || "${OTA_REQUIRE_SIM:-0}" == "1" ]]; then
  [[ "${OTA_SIM_BOOT_OK:-0}" == "1" ]] || fail "set OTA_SIM_BOOT_OK=1 after production-config iOS Simulator boot shows Sign in chrome (and sign-in when available)"
fi

if [[ "$REQUIRE_SIM" == "1" || "${OTA_REQUIRE_SIM:-0}" == "1" ]]; then
  echo "R19 OTA gate PASS (static+unit; sim stamp present)"
else
  echo "R19 OTA gate PASS (static+unit; sim stamp not required this run)"
fi
