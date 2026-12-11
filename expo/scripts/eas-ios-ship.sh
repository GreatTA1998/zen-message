#!/usr/bin/env bash
# Production iOS ship: EAS build → download IPA → check:native-abi → submit → Public TF assign.
# Usage: ./scripts/eas-ios-ship.sh
# Optional: SKIP_BUILD=1 BUILD_ID=<eas-build-id> to submit/assign an existing build.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
fail() { echo "eas-ios-ship FAIL: $*" >&2; exit 1; }

BUILD_ID="${BUILD_ID:-}"
if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  OUT="$(npx eas-cli@latest build --platform ios --profile production --non-interactive --no-wait --json)"
  BUILD_ID="$(printf '%s' "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const j=JSON.parse(s);const b=Array.isArray(j)?j[0]:j;if(!b?.id)process.exit(2);console.log(b.id)})')"
  [[ -n "$BUILD_ID" ]] || fail "could not parse EAS build id"
  echo "eas-ios-ship: building $BUILD_ID"
  npx eas-cli@latest build:view "$BUILD_ID" --json >/dev/null
  for _ in $(seq 1 80); do
    ST="$(npx eas-cli@latest build:view "$BUILD_ID" --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>console.log(JSON.parse(s).status||""))')"
    echo "eas-ios-ship: build status=$ST"
    case "$ST" in FINISHED) break ;; ERRORED|CANCELED|CANCELLED) fail "build $ST" ;; esac
    sleep 60
  done
  [[ "$ST" == "FINISHED" ]] || fail "build did not finish"
else
  [[ -n "$BUILD_ID" ]] || fail "SKIP_BUILD=1 requires BUILD_ID"
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
URL="$(npx eas-cli@latest build:view "$BUILD_ID" --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const a=JSON.parse(s).artifacts||{};console.log(a.applicationArchiveUrl||a.buildUrl||"")}')"
[[ -n "$URL" ]] || fail "no IPA URL for $BUILD_ID"
curl -fsSL -o "$TMP/build.ipa" "$URL"
./scripts/check-native-abi.sh "$TMP/build.ipa" || fail "check:native-abi"

npx eas-cli@latest submit --platform ios --id "$BUILD_ID" --profile production --non-interactive --wait
TF_PUBLIC_ONLY="${TF_PUBLIC_ONLY:-1}" ./scripts/tf-public-assign.sh "$BUILD_ID"
echo "eas-ios-ship PASS build=$BUILD_ID"
