#!/usr/bin/env bash
# One-command iOS Simulator sign-in check for Zen Message (local Mac).
# Requires: Xcode Simulator, Maestro (~/.maestro/bin), Java 17+ for Maestro.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UDID="${SIM_UDID:-}"
APP_ID="com.greatta1998.zenmessage"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export PATH="$JAVA_HOME/bin:${HOME}/.maestro/bin:$PATH"
export EXPO_USE_PRECOMPILED_MODULES="${EXPO_USE_PRECOMPILED_MODULES:-0}"

cd "$ROOT"

if [[ -z "$UDID" ]]; then
  UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone 17 \(/ && /Shutdown|Booted/ {print $2; exit}')"
fi
[[ -n "$UDID" ]] || { echo "No iPhone 17 simulator found"; exit 1; }
xcrun simctl boot "$UDID" 2>/dev/null || true

if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  if [[ ! -d ios ]]; then
    npx expo prebuild --platform ios --no-install
    (cd ios && pod install)
  fi
  npx expo run:ios --device "$UDID"
fi

APP="$(xcrun simctl get_app_container booted "$APP_ID")"
echo "== Info.plist URL schemes =="
/usr/libexec/PlistBuddy -c 'Print :CFBundleURLTypes' "$APP/Info.plist"

FLOW="$(mktemp -t zen-signin).yaml"
cat > "$FLOW" <<'YAML'
appId: com.greatta1998.zenmessage
---
- launchApp
- extendedWaitUntil:
    visible: "Sign in with Google"
    timeout: 30000
- tapOn: "Sign in with Google"
- extendedWaitUntil:
    visible: ".*accounts.google.com.*|.*Could not finish.*"
    timeout: 20000
- takeScreenshot: google-after-tap
- runFlow:
    when:
      visible: "Cancel"
    commands:
      - tapOn: "Cancel"
- tapOn: "Sign in with Apple"
- extendedWaitUntil:
    visible: ".*Apple Account.*|.*Could not finish.*|.*Sign in with Apple.*"
    timeout: 20000
- takeScreenshot: apple-after-tap
YAML

echo "== Maestro sign-in flow =="
maestro --device "$UDID" test "$FLOW"
echo "OK: Google should show accounts.google.com consent (not google_sign_in_failed)."
echo "Apple without a Simulator Apple ID stops at Settings; that is expected."
