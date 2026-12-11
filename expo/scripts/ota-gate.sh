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
# Portable (no ripgrep): GitHub Actions ubuntu has grep only.
has() { grep -E -q "$1" "$2"; }

mkdir -p "$GATE_DIR"

# --- production-config static ---
if grep -E -R -n "EXPO_PUBLIC_FIREBASE_EMULATOR[[:space:]]*=[[:space:]]*['\"]1['\"]" app.config.js app.json eas.json 2>/dev/null; then
  fail "EXPO_PUBLIC_FIREBASE_EMULATOR=1 must not be baked into app config"
fi
has "PROD_API_HOST[[:space:]]*=[[:space:]]*'https://zen-messenger\\.vercel\\.app'" src/data/host.js \
  || fail "PROD_API_HOST must be https://zen-messenger.vercel.app"
has "host_timeout" src/data/host.js || fail "hostPost must map abort to host_timeout (R23)"
has "mintToken reuses existing letter-uid identity" ../src/lib/accounts.test.js \
  || fail "R23 letter-uid mint regression missing"
has "withDiag" src/telemetry.js || fail "R24/R25 withDiag missing"
has "AUTH_TOKEN_TIMEOUT_MS" src/data/auth.js || fail "R24 auth token timeout missing"
has "apple_no_identity_token" src/appleSignIn.js || fail "R24 apple empty identityToken code missing"
has "installRelease|diagnosticsText" src/telemetry.js || fail "R25 telemetry release/diagnostics missing"
has "R26_MODE" scripts/r26-gate.sh || fail "R26 gate script missing (released binary + candidate OTA)"
has "sign_in.token_mint" src/data/auth.js || fail "R25 sign-in stage events missing"
has "ready: true, error" src/data/useSnapshot.js || fail "useSnapshot must set ready:true on error (R19)"
has "crashed: Boolean\\(inboxError\\)" App.js || fail "Session must map inboxError → safe"
has "phase === 'safe'" App.js || fail "Session must render SafeMode for BootPhase safe"
has "safe-detail|safeDetail" App.js || fail "SafeMode must show inbox error detail"
has "force-quit" src/appUpdate.js || fail "update copy must say force-quit"

# --- R20: composite query shapes ↔ firestore.indexes.json (emulator cannot catch this) ---
node scripts/check-firestore-indexes.mjs || fail "R20 firestore.indexes.json does not cover app query shapes"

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
HBC="$(find "$EXPORT_DIR" -name '*.hbc' | head -1)"
[[ -n "$HBC" ]] || fail "expo export produced no iOS HBC bundle"
# HBC is binary
grep -a -E -q "zen-messenger\\.vercel\\.app" "$HBC" || fail "export missing PROD_API_HOST zen-messenger.vercel.app"
grep -a -F -q "Sign in with Google" "$HBC" || fail "export missing Sign-in chrome marker"
if grep -a -E -q "EXPO_PUBLIC_FIREBASE_EMULATOR.=.1|EXPO_PUBLIC_FIREBASE_EMULATOR=1" "$HBC"; then
  fail "export appears to bake Firebase emulator flag"
fi

if [[ "$MODE" == "ci" ]]; then
  echo "ota:gate:ci PASS sha=$SHA (unit+export; no .ok — need Mac sim:gate)"
  exit 0
fi

[[ "$MODE" == "full" ]] || fail "unknown mode $MODE (use full|ci)"
[[ -f "$GATE_DIR/$SHA.sim" ]] || fail "missing $GATE_DIR/$SHA.sim — run npm run sim:gate on Mac for this SHA"
# R26: released native + candidate OTA (see scripts/r26-gate.sh). Dev Client sim:gate is not enough.
R26="$GATE_DIR/$SHA.r26"
[[ -f "$R26" ]] || fail "missing $R26 — run npm run r26:gate on Mac/device (TF build + candidate OTA)"
grep -q '^ok ' "$R26" || fail "r26 stamp missing ok line: $R26"
grep -q "^sha=$SHA\$" "$R26" || fail "r26 stamp sha mismatch (need exact HEAD)"
grep -q '^updateId=' "$R26" || fail "r26 stamp missing updateId="
grep -q '^nativeBuild=' "$R26" || fail "r26 stamp missing nativeBuild="
# Device IPA cannot run on Simulator; production ships require device stamp unless explicitly waived.
if [[ "${R26_REQUIRE_DEVICE:-1}" == "1" ]]; then
  grep -q '^mode=device$' "$R26" || fail "r26 stamp mode must be device (sim-only false-greened TF17+f5639826). Set R26_REQUIRE_DEVICE=0 only for explicit waiver"
fi
printf 'ok %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$GATE_DIR/$SHA.ok"
echo "ota:gate PASS sha=$SHA (wrote .ota-gate/$SHA.ok; r26=$(grep '^mode=' "$R26"))"
