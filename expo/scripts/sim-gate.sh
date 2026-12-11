#!/usr/bin/env bash
# Warm iOS Simulator boot gate. Mac worker owns the heavy path; this is the stamp contract.
# Success = production-config app shows Sign-in chrome; writes expo/.ota-gate/<sha>.sim
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
GATE_DIR="$ROOT/.ota-gate"
SHA="$(git rev-parse HEAD)"
APP_ID="com.greatta1998.zenmessage"
mkdir -p "$GATE_DIR"
fail() { echo "sim:gate FAIL: $*" >&2; exit 1; }

[[ "$(uname -s)" == "Darwin" ]] || fail "requires macOS + iOS Simulator (Mac worker)"

# Prefer an already-installed warm sim (SKIP_BUILD=1). Install only when asked.
UDID="${SIM_UDID:-}"
if [[ -z "$UDID" ]]; then
  UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone/ && /Booted/ {print $2; exit}')"
  [[ -n "$UDID" ]] || UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone 1[567]/ && /Shutdown|Booted/ {print $2; exit}')"
fi
[[ -n "$UDID" ]] || fail "no iPhone Simulator found"
xcrun simctl boot "$UDID" 2>/dev/null || true

if [[ "${SKIP_BUILD:-1}" != "1" ]]; then
  npx expo run:ios --device "$UDID"
fi

xcrun simctl terminate "$UDID" "$APP_ID" 2>/dev/null || true
xcrun simctl launch "$UDID" "$APP_ID" >/dev/null

# Boot chrome: Maestro if present, else fail closed (agents must not fake a sim stamp).
if command -v maestro >/dev/null 2>&1; then
  FLOW="$(mktemp -t zen-sim-gate).yaml"
  cat >"$FLOW" <<'YAML'
appId: com.greatta1998.zenmessage
---
- launchApp
- extendedWaitUntil:
    visible: "Sign in with Google"
    timeout: 30000
YAML
  maestro --device "$UDID" test "$FLOW"
  rm -f "$FLOW"
else
  fail "maestro not installed — cannot prove Sign-in chrome (install Maestro or use Mac warm-rig)"
fi

printf 'ok %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$GATE_DIR/$SHA.sim"
echo "sim:gate PASS sha=$SHA (wrote .ota-gate/$SHA.sim)"
