#!/usr/bin/env bash
# Fail closed: production EAS Update only with a fresh ota:gate .ok stamp for exact HEAD.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
TOP="$(git rev-parse --show-toplevel)"
SHA="$(git rev-parse HEAD)"
STAMP="$ROOT/.ota-gate/$SHA.ok"
fail() { echo "eas:update FAIL: $*" >&2; exit 1; }

git -C "$TOP" diff --quiet HEAD || fail "working tree dirty — commit first so stamp SHA matches the bundle"
git -C "$TOP" diff --cached --quiet HEAD || fail "index dirty — commit first"
[[ -f "$STAMP" ]] || fail "no stamp $STAMP — run: npm run sim:gate && npm run ota:gate"

ARGS=()
has_channel=0
for a in "$@"; do
  ARGS+=("$a")
  case "$a" in --channel|--channel=*) has_channel=1 ;; esac
done
if [[ $has_channel -eq 0 ]]; then
  ARGS=(--channel production --environment production "${ARGS[@]}")
fi

echo "eas:update: stamp ok for $SHA → eas update ${ARGS[*]}"
exec npx eas-cli@latest update "${ARGS[@]}" --non-interactive
