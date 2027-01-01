#!/usr/bin/env bash
# Fail closed: production EAS Update only with a fresh ota:gate .ok stamp for exact HEAD.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
TOP="$(git rev-parse --show-toplevel)"
SHA="$(git rev-parse HEAD)"
STAMP="$ROOT/.ota-gate/$SHA.ok"
fail() { echo "eas:update FAIL: $*" >&2; exit 1; }

node scripts/check-named-imports.mjs || fail "named import check failed"
node scripts/fingerprint-guard.mjs --ota || fail "fingerprint differs from native-runtime.json"
git -C "$TOP" diff --quiet HEAD || fail "working tree dirty — commit first so stamp SHA matches the bundle"
git -C "$TOP" diff --cached --quiet HEAD || fail "index dirty — commit first"
if [[ "${OTA_FAST_LANE:-0}" == 1 ]]; then
  git -C "$TOP" fetch -q origin main || fail "fast lane could not fetch origin/main"
  [[ "$SHA" == "$(git -C "$TOP" rev-parse origin/main)" ]] || fail "fast lane requires HEAD to be the tip of main"
  PR_HEAD="$(gh api "repos/{owner}/{repo}/commits/$SHA/pulls" --jq '[.[]|select(.merged_at!=null and .merge_commit_sha=="'"$SHA"'")]|.[0].head.sha')"
  [[ -n "$PR_HEAD" && "$PR_HEAD" != null ]] || fail "fast lane requires a merged PR whose merge commit is $SHA"
  [[ "$(gh api "repos/{owner}/{repo}/commits/$PR_HEAD/check-runs?per_page=100" --jq '[.check_runs[]|select(.name=="export-boot-smoke")]|sort_by(.completed_at//"")|last.conclusion')" == success ]] || fail "fast lane requires green export-boot-smoke on $PR_HEAD"
  echo "eas:update: fast lane, no sim gate sha=$SHA prHead=$PR_HEAD"
else
  [[ -f "$STAMP" ]] || fail "no stamp $STAMP — run: npm run sim:gate && npm run ota:gate"
fi

ARGS=("$@")
has_channel=0
TITLE=""
prev=""
for a in "$@"; do
  case "$prev" in -m|--message) TITLE="$a" ;; esac
  case "$a" in --message=*) TITLE="${a#--message=}" ;; --channel|--channel=*) has_channel=1 ;; esac
  prev="$a"
done
TITLE="$(printf '%s' "$TITLE" | tr -d '\r\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
[[ -n "$TITLE" && ${#TITLE} -le 80 ]] || fail "title required (one user-facing line ≤80): -m \"Fixes time wheel not saving\""
export OTA_TITLE="$TITLE"
[[ $has_channel -eq 1 ]] || ARGS=(--channel production --environment production "${ARGS[@]}")

echo "eas:update: $([[ "${OTA_FAST_LANE:-0}" == 1 ]] && echo 'fast lane, no sim gate' || echo "stamp ok") for $SHA title=$OTA_TITLE → eas update ${ARGS[*]}"
# Publish, then record the update in Firestore appUpdates for "Update history".
# Recording is best effort: a failure only warns and never fails the publish.
OUT="$(mktemp)"
trap 'rm -f "$OUT"' EXIT
if npx eas-cli@latest update "${ARGS[@]}" --non-interactive --json | tee "$OUT"; then
  node scripts/record-app-update.mjs --from-publish "$OUT" --github --soft || echo "warning: update history not recorded" >&2
else
  exit "${PIPESTATUS[0]}"
fi
