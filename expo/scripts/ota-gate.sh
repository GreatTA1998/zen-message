#!/usr/bin/env bash
# R19 single OTA gate. Modes: full (default) | ci
# full: unit + emulator + export smoke + require sim stamp for HEAD → write .ok
# ci:   unit + export smoke (Linux PR). Never writes .ok (cannot prove Simulator boot).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
MODE="${1:-full}"
GATE_DIR="$ROOT/.ota-gate"
SHA="$(git rev-parse HEAD)"
fail() { echo "ota:gate FAIL: $*" >&2; exit 1; }

mkdir -p "$GATE_DIR"

# --- production-config static ---
rg -n "EXPO_PUBLIC_FIREBASE_EMULATOR\\s*=\\s*['\"]1['\"]" app.config.js app.json eas.json 2>/dev/null \
  && fail "EXPO_PUBLIC_FIREBASE_EMULATOR=1 must not be baked into app config" || true
rg -n "PROD_API_HOST\\s*=\\s*'https://zen-messenger\\.vercel\\.app'" src/data/host.js >/dev/null \
  || fail "PROD_API_HOST must be https://zen-messenger.vercel.app"
rg -n "ready: true, error" src/data/useSnapshot.js >/dev/null || fail "useSnapshot must set ready:true on error (R19)"
rg -n "crashed: Boolean\\(inboxError\\)" App.js >/dev/null || fail "Session must map inboxError → safe"
rg -n "phase === 'safe'" App.js >/dev/null || fail "Session must render SafeMode for BootPhase safe"

# --- unit ---
npm test

# --- emulator (full only) ---
if [[ "$MODE" == "full" ]]; then
  export FIRESTORE_EMULATOR_HOST="${FIRESTORE_EMULATOR_HOST:-127.0.0.1:8085}"
  npm run test:emulator
fi

# --- production export smoke ---
EXPORT_DIR="${OTA_EXPORT_DIR:-$GATE_DIR/export-$SHA}"
rm -rf "$EXPORT_DIR"
CI=1 npx expo export --platform ios --output-dir "$EXPORT_DIR" >/dev/null
# Bundle must be production-config: reachable host, login chrome (HBC is binary — use -a).
HBC="$(find "$EXPORT_DIR" -name '*.hbc' | head -1)"
[[ -n "$HBC" ]] || fail "expo export produced no iOS HBC bundle"
rg -a -q "zen-messenger\\.vercel\\.app" "$HBC" || fail "export missing PROD_API_HOST zen-messenger.vercel.app"
rg -a -q "Sign in with Google" "$HBC" || fail "export missing Sign-in chrome marker"
rg -a -q "EXPO_PUBLIC_FIREBASE_EMULATOR.=.1|EXPO_PUBLIC_FIREBASE_EMULATOR=1" "$HBC" \
  && fail "export appears to bake Firebase emulator flag" || true

if [[ "$MODE" == "ci" ]]; then
  echo "ota:gate:ci PASS sha=$SHA (unit+export; no .ok — need Mac sim:gate)"
  exit 0
fi

[[ "$MODE" == "full" ]] || fail "unknown mode $MODE (use full|ci)"
[[ -f "$GATE_DIR/$SHA.sim" ]] || fail "missing $GATE_DIR/$SHA.sim — run npm run sim:gate on Mac for this SHA"
printf 'ok %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$GATE_DIR/$SHA.ok"
echo "ota:gate PASS sha=$SHA (wrote .ota-gate/$SHA.ok)"
