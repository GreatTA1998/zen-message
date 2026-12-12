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
TITLE=""
prev=""
for a in "$@"; do
  ARGS+=("$a")
  case "$prev" in -m|--message) TITLE="$a" ;; esac
  case "$a" in
    --message=*) TITLE="${a#--message=}" ;;
    --channel|--channel=*) has_channel=1 ;;
  esac
  prev="$a"
done
TITLE="$(printf '%s' "$TITLE" | tr -d '\r\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
[[ -n "$TITLE" ]] || fail "title required (one user-facing line): npm run eas:update -- -m \"Fixes time wheel not saving\""
[[ ${#TITLE} -le 80 ]] || fail "title must be ≤80 chars"
export OTA_TITLE="$TITLE"
if [[ $has_channel -eq 0 ]]; then
  ARGS=(--channel production --environment production "${ARGS[@]}")
fi

echo "eas:update: stamp ok for $SHA title=$OTA_TITLE → eas update ${ARGS[*]}"
exec npx eas-cli@latest update "${ARGS[@]}" --non-interactive
