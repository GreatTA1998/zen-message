#!/usr/bin/env bash
# CI/local: Expo SDK dependency alignment (would have flagged precompiled leaf vs core skew risk).
# Fails on expo install --check mismatches. expo-doctor peer/config warnings are reported but
# only "packages match versions" / install --check hard-fail here (deterministic SDK pin).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
fail() { echo "check-expo-deps FAIL: $*" >&2; exit 1; }

# Hard invariant: no expo-image-manipulator (prebuilt ABI broke TF17 launch).
if grep -E -q '"expo-image-manipulator"' package.json; then
  fail "expo-image-manipulator must stay removed (TF17 dyld ExpoModulesCore._classTypes)"
fi
if [[ -d node_modules/expo-image-manipulator ]]; then
  fail "node_modules still has expo-image-manipulator — npm ci / uninstall"
fi

# EAS must build Expo modules from source (AGENTS.md / TF17).
grep -q 'EXPO_USE_PRECOMPILED_MODULES' eas.json \
  || fail "eas.json must set EXPO_USE_PRECOMPILED_MODULES=0 for production"
grep -E -q '"EXPO_USE_PRECOMPILED_MODULES"[[:space:]]*:[[:space:]]*"0"' eas.json \
  || fail "eas.json production env must set EXPO_USE_PRECOMPILED_MODULES to \"0\""

echo "check-expo-deps: running npx expo install --check"
if ! npx expo install --check; then
  fail "expo install --check reported incompatible packages — run: npx expo install --fix"
fi

echo "check-expo-deps: running npx expo-doctor (advisory log; install --check is the hard gate)"
npx expo-doctor || echo "check-expo-deps: expo-doctor reported issues (non-fatal if install --check passed)"

echo "check-expo-deps PASS"
