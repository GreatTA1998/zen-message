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
android_hash="$(node node_modules/@expo/fingerprint/bin/cli.js fingerprint:generate --platform android | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).hash))')"
[[ "$android_hash" == "3710701e2e425f4b087d6631c840d4b06f568bbd" ]] || fail "Android fingerprint differs ($android_hash)"
node scripts/fingerprint-guard.mjs --ota || fail "fingerprint differs from native-runtime.json"
git -C "$TOP" diff --quiet HEAD || fail "working tree dirty — commit first so stamp SHA matches the bundle"
git -C "$TOP" diff --cached --quiet HEAD || fail "index dirty — commit first"
if [[ "${OTA_FAST_LANE:-0}" == 1 ]]; then
  git -C "$TOP" fetch -q origin main || fail "fast lane could not fetch origin/main"
  MAIN_FIX=2718bbd
  git -C "$TOP" merge-base --is-ancestor "$MAIN_FIX" origin/main || fail "equivalent feature is not on main"
  git -C "$TOP" merge-base --is-ancestor 66eaa404600d11ab8844db7ed45ce32d188133b1 "$SHA" || fail "maintenance base missing"
  while IFS= read -r f; do
    case "$f" in
      expo/src/stickers.test.js|expo/src/ComposerFooter.js|expo/src/appUpdate.js|expo/src/updateNotice.js|expo/scripts/check-named-imports.mjs|expo/package.json|expo/src/useKeyboardInset.js|expo/src/BugReportSheet.js|expo/src/ChatScreen.js|expo/src/ChatSettings.js|expo/src/snackbarTiming.js|expo/src/Snackbar.test.js|expo/src/Snackbar.js|expo/src/ThreadMessage.test.js|expo/src/UpdateBanner.js|expo/src/appUpdate.test.js|expo/src/composerGeometry.js|expo/src/keyboardOverlap.test.js|expo/src/keyboardOverlap.js|expo/src/composerGeometry.test.js|expo/src/deletedContact.test.js|expo/src/updateBannerSpace.js|expo/src/ChatSettings.test.js|expo/scripts/eas-update.sh|expo/src/GroupSheet.js|expo/src/FileAttachmentBubble.js|expo/src/MessageActions.js|expo/src/ThreadMessage.js|expo/src/saveChatMedia.js|expo/src/saveChatMedia.test.js|expo/src/useMediaUri.js|expo/App.js|expo/src/SilentUpdates.js|expo/src/UpdateStatusRow.js|expo/src/silentUpdate.js|expo/src/boot.js|expo/scripts/ota-gate.sh|expo/src/appleSignIn.js|expo/src/externalFlow.js|expo/src/googleSignIn.android.js|expo/src/googleSignIn.ios.js|expo/src/installedVersion.js|expo/src/notify.js|expo/src/openAttachment.js|expo/src/pickAttachment.js|expo/src/pickAudio.js|expo/src/pickPhoto.js|expo/src/push.js|expo/src/reuseGuard.test.js|expo/src/deviceTelemetry.js|expo/index.js|expo/scripts/device-status.mjs|expo/src/boot.test.js|firestore.rules|expo/src/data/firebase.js|expo/src/data/firebase.native.js|expo/src/data/firebase.web.js|expo/src/data/useSnapshot.js|expo/src/data/actions.js|expo/src/data/willReplySoon.js|expo/src/data/willReplySoon.test.js|expo/src/contactLongPress.test.js|expo/scripts/record-app-update.mjs|expo/src/UpdateHistorySheet.js|expo/src/updateHistory.js|expo/src/updateHistory.test.js|expo/src/ContactStrip.js|expo/src/ModeSwitch.js|expo/src/Toggle.js|expo/src/chatTheme.js|expo/src/ReplyLaterMarker.js|expo/src/contactPrefsSync.js|expo/src/contactPrefsSync.test.js|expo/src/useContactPrefs.js|expo/src/session.js|expo/src/GlassPill.js|expo/src/ReactionBar.js|expo/src/RecursiveMessage.js|expo/src/inkPill.js|expo/src/inkPill.test.js|expo/src/themeTokens.js|expo/src/AudioFileBubble.js|expo/src/WillReplySoonLine.js|expo/src/messageBubble.js|expo/src/MenuMoreRow.js|expo/src/bugReport.test.js|expo/src/delivery.test.js|expo/src/contactGeometry.js|expo/src/contactOrder.test.js|expo/src/DrawModal.js|expo/src/LoginView.js|expo/src/ShareTargetSheet.js|expo/src/StickerTray.js|expo/src/contacts.js|expo/src/stickerExport.js|expo/src/themeColors.test.js|expo/assets/scenes/celadon-lake-dark.jpg|expo/assets/scenes/coastal-dusk-dark.jpg|expo/assets/scenes/lavender-mist-dark.jpg|expo/assets/scenes/morning-mist-dark.jpg|expo/assets/scenes/pale-sky-dark.jpg|expo/assets/scenes/warm-sand-dark.jpg|expo/src/chatScenePick.test.js|expo/src/chatScenes.js) ;;
      *) fail "unexpected maintenance backport file: $f" ;;
    esac
  done < <(git -C "$TOP" diff --name-only 66eaa404600d11ab8844db7ed45ce32d188133b1 "$SHA")
  PR_HEAD="$(gh api "repos/{owner}/{repo}/commits/$MAIN_FIX/pulls" --jq '[.[]|select(.merged_at!=null)]|.[0].head.sha')"
  [[ -n "$PR_HEAD" && "$PR_HEAD" != null ]] || fail "fast lane requires merged main PR"
  [[ "$(gh api "repos/{owner}/{repo}/commits/$PR_HEAD/check-runs?per_page=100" --jq '[.check_runs[]|select(.name=="export-boot-smoke")]|sort_by(.completed_at//"")|last.conclusion')" == success ]] || fail "fast lane requires green export-boot-smoke"
  echo "eas:update: fast lane for maintenance backport sha=$SHA mainFix=$MAIN_FIX"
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
  node scripts/record-app-update.mjs --from-publish "$OUT" --soft || echo "warning: update history not recorded" >&2
else
  exit "${PIPESTATUS[0]}"
fi
