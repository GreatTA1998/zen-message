#!/usr/bin/env bash
# Mac/device: after building a Release .app or unpacking an .ipa, verify Expo frameworks
# do not strongly reference ExpoModulesCore symbols that core does not export.
# Catches TF17-class dyld aborts before TestFlight submit.
#
# Usage:
#   ./scripts/check-native-abi.sh /path/to/ZenMessage.app
#   ./scripts/check-native-abi.sh /path/to/build.ipa
set -euo pipefail
fail() { echo "check-native-abi FAIL: $*" >&2; exit 1; }
log() { echo "check-native-abi: $*"; }

TARGET="${1:-}"
[[ -n "$TARGET" ]] || fail "usage: $0 <ZenMessage.app|build.ipa>"

APP=""
TMP=""
cleanup() { [[ -n "${TMP:-}" && -d "$TMP" ]] && rm -rf "$TMP"; }
trap cleanup EXIT

if [[ "$TARGET" == *.ipa ]]; then
  TMP="$(mktemp -d)"
  unzip -q "$TARGET" -d "$TMP"
  APP="$(find "$TMP" -name '*.app' -type d | head -1)"
  [[ -n "$APP" ]] || fail "no .app inside $TARGET"
elif [[ -d "$TARGET" ]]; then
  APP="$TARGET"
else
  fail "not an .app or .ipa: $TARGET"
fi

FW="$APP/Frameworks"
CORE="$FW/ExpoModulesCore.framework/ExpoModulesCore"
[[ -f "$CORE" ]] || fail "missing ExpoModulesCore at $CORE"

# Surgical ban: ExpoImageManipulator caused TF17 (prebuilt vs core ABI).
if [[ -d "$FW/ExpoImageManipulator.framework" ]]; then
  fail "ExpoImageManipulator.framework present — remove expo-image-manipulator or rebuild without precompiled leaf"
fi

# Generic: any sibling Expo*.framework that strings-references a Core Swift symbol
# containing _classTypes must also appear in Core (TF17 smoking gun).
MISSING=0
SYM_CLASS='_classTypesSayAA12SharedObject'
if command -v strings >/dev/null 2>&1; then
  CORE_HAS=0
  strings "$CORE" | grep -F -q "$SYM_CLASS" && CORE_HAS=1 || true
  for dir in "$FW"/Expo*.framework; do
    [[ -d "$dir" ]] || continue
    name="$(basename "$dir" .framework)"
    bin="$dir/$name"
    [[ -f "$bin" ]] || continue
    [[ "$name" == "ExpoModulesCore" ]] && continue
    if strings "$bin" | grep -F -q "$SYM_CLASS"; then
      if [[ "$CORE_HAS" -eq 0 ]]; then
        echo "check-native-abi FAIL: $name references $SYM_CLASS but ExpoModulesCore does not export it" >&2
        MISSING=1
      else
        log "ok $name ↔ core both mention $SYM_CLASS"
      fi
    fi
  done
else
  log "WARN: strings not available — skipped symbol string scan"
fi

[[ "$MISSING" -eq 0 ]] || fail "ABI skew between Expo leaf frameworks and ExpoModulesCore"

log "PASS app=$(basename "$APP") (no ExpoImageManipulator; core ABI string check ok)"
