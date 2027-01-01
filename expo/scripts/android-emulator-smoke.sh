#!/usr/bin/env bash
# Emulator/simulator smoke run for Zen Message, signed in as a dedicated test account (no Google login).
# Run on Elton's Mac from anywhere:  expo/scripts/android-emulator-smoke.sh [options]
#
#   --platform android|ios   default android
#   --account a|b            test account to sign in as (default a = "Zen Test A", chat with "Zen Test B")
#   --keyboard               tap the composer so the keyboard opens before the final screenshot
#   --screenshot PATH        where to save the final screenshot (default /tmp/zen-smoke/<platform>-<time>.png)
#   --shot NAME              also save an extra screenshot now (repeatable), saved next to --screenshot
#   --tap X,Y                tap absolute pixels (repeatable, in order)
#   --text TEXT              type text into the focused field
#   --apk PATH               Android debug APK (default: this checkout's expo/android build output)
#   --app PATH               iOS Simulator debug ZenMessage.app
#   --metro-port N           Metro port (default 8083)
#   --no-metro               assume Metro for this checkout is already running on --metro-port
#   --keep-metro             leave Metro running afterwards
#   --fresh                  clear the app's data first (signs out any previous session)
#
# Debug builds only: the test sign-in runs only when __DEV__ is true, i.e. JS loaded from Metro by a
# debug build. The credentials come from ~/.zen-test-accounts.json (chmod 600) and are written into the
# debug app's private AsyncStorage as the harness record; the app deletes the password after use.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PLATFORM=android ACCOUNT=a KEYBOARD=0 SHOT="" APK="" APP="" PORT=8083 METRO=1 KEEP_METRO=0 FRESH=0
AVD="${ZEN_ANDROID_AVD:-Pixel_ATD}"
BUNDLE=com.greatta1998.zenmessage
ACTIONS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --platform) PLATFORM="$2"; shift 2 ;;
    --account) ACCOUNT="$2"; shift 2 ;;
    --keyboard) KEYBOARD=1; shift ;;
    --screenshot) SHOT="$2"; shift 2 ;;
    --shot) ACTIONS+=("shot:$2"); shift 2 ;;
    --tap) ACTIONS+=("tap:$2"); shift 2 ;;
    --text) ACTIONS+=("text:$2"); shift 2 ;;
    --apk) APK="$2"; shift 2 ;;
    --app) APP="$2"; shift 2 ;;
    --metro-port) PORT="$2"; shift 2 ;;
    --no-metro) METRO=0; shift ;;
    --keep-metro) KEEP_METRO=1; shift ;;
    --fresh) FRESH=1; shift ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
[[ -n "$SHOT" ]] || { mkdir -p /tmp/zen-smoke; SHOT="/tmp/zen-smoke/$PLATFORM-$(date +%Y%m%d-%H%M%S).png"; }
mkdir -p "$(dirname "$SHOT")"
SHOT_DIR="$(cd "$(dirname "$SHOT")" && pwd)"
log() { echo "smoke: $*" >&2; }
fail() { echo "smoke FAIL: $*" >&2; exit 1; }

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
ADB="$ANDROID_HOME/platform-tools/adb"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export PATH="$JAVA_HOME/bin:$PATH"
cd "$ROOT"

# ---------- Metro (serves this checkout's JS; debug builds load it, so __DEV__ is true) ----------
metro_up() { curl -sf "http://127.0.0.1:$PORT/status" >/dev/null 2>&1; }
METRO_PID=""
if [[ "$METRO" == 1 ]]; then
  if metro_up; then
    OWNER="$(lsof -a -p "$(lsof -tiTCP:"$PORT" -sTCP:LISTEN | head -1)" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
    [[ "$OWNER" == "$ROOT"* ]] || fail "port $PORT is used by Metro from $OWNER; pass --metro-port"
    log "metro :$PORT already running for this checkout"
  else
    log "starting metro :$PORT"
    env -u EXPO_PUBLIC_FIREBASE_EMULATOR npx expo start --dev-client --port "$PORT" >"/tmp/zen-smoke-metro-$PORT.log" 2>&1 &
    METRO_PID=$!
    for _ in $(seq 1 90); do metro_up && break; sleep 1; done
    metro_up || fail "metro did not start (see /tmp/zen-smoke-metro-$PORT.log)"
  fi
else
  metro_up || fail "metro not running on :$PORT"
fi
cleanup() {
  if [[ -n "$METRO_PID" && "$KEEP_METRO" != 1 ]]; then kill "$METRO_PID" 2>/dev/null || true; fi
}
trap cleanup EXIT

# ---------- test account harness ----------
node scripts/zen-test-accounts.mjs setup >/dev/null || fail "test account setup failed"
HARNESS="$(node scripts/zen-test-accounts.mjs harness "$ACCOUNT")"
FRIEND_ID="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).friendId)' "$HARNESS")"
FRIEND_NAME="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).friendName)' "$HARNESS")"

if [[ "$PLATFORM" == android ]]; then
  # ---------- boot ----------
  if ! "$ADB" devices | grep -qE '^emulator-[0-9]+\s+device'; then
    log "booting AVD $AVD"
    nohup "$ANDROID_HOME/emulator/emulator" -avd "$AVD" -no-snapshot-save -no-boot-anim >"/tmp/zen-smoke-emulator.log" 2>&1 &
  fi
  "$ADB" wait-for-device
  for _ in $(seq 1 180); do [[ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]] && break; sleep 2; done
  [[ "$("$ADB" shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] || fail "emulator did not boot"
  "$ADB" shell input keyevent 82 >/dev/null 2>&1 || true
  # The ATD image can boot with HWUI drawing disabled, which makes every screenshot black.
  "$ADB" shell setprop debug.hwui.drawing_enabled 1 >/dev/null 2>&1 || true
  log "emulator booted"

  # ---------- install debug APK ----------
  [[ -n "$APK" ]] || APK="$ROOT/android/app/build/outputs/apk/debug/app-debug.apk"
  if [[ "$FRESH" == 1 ]]; then "$ADB" shell pm clear "$BUNDLE" >/dev/null 2>&1 || true; fi
  if [[ -f "$APK" ]]; then
    if ! "$ADB" install -r -d -g "$APK" >/dev/null 2>&1; then
      # A release build signed with another key cannot be replaced in place; emulator only.
      "$ADB" uninstall "$BUNDLE" >/dev/null 2>&1 || true
      "$ADB" install -g "$APK" >/dev/null || fail "adb install failed"
    fi
    log "installed $APK"
  else
    "$ADB" shell pm path "$BUNDLE" >/dev/null 2>&1 || fail "no debug APK at $APK and app not installed (build with: cd expo/android && ./gradlew assembleDebug)"
    log "using installed app (no APK at $APK)"
  fi
  "$ADB" shell run-as "$BUNDLE" true 2>/dev/null || fail "installed app is not debuggable; use a debug APK"
  "$ADB" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null
  "$ADB" reverse tcp:8081 "tcp:$PORT" >/dev/null

  launch() {
    "$ADB" shell am force-stop "$BUNDLE"
    "$ADB" shell am start -a android.intent.action.VIEW -d "com.greatta1998.zenmessage://expo-development-client/?url=http%3A%2F%2Flocalhost%3A$PORT" "$BUNDLE" >/dev/null 2>&1 \
      || "$ADB" shell monkey -p "$BUNDLE" 1 >/dev/null 2>&1
  }
  # First launch creates the AsyncStorage database.
  launch; sleep 8; "$ADB" shell am force-stop "$BUNDLE"

  # ---------- write harness into RKStorage ----------
  TMP="$(mktemp -d)"
  "$ADB" shell am force-stop "$BUNDLE"
  for f in RKStorage RKStorage-wal RKStorage-shm; do
    "$ADB" exec-out run-as "$BUNDLE" cat "databases/$f" > "$TMP/$f" 2>/dev/null || rm -f "$TMP/$f"
  done
  # The database only appears once JS has run; start an empty one if the first launch could not load JS.
  [[ -s "$TMP/RKStorage" ]] || rm -f "$TMP/RKStorage" "$TMP/RKStorage-wal" "$TMP/RKStorage-shm"
  HARNESS="$HARNESS" FRIEND_ID="$FRIEND_ID" PORT="$PORT" python3 - "$TMP" <<'PY'
import json, os, sqlite3, sys
d = sys.argv[1]
db = sqlite3.connect(os.path.join(d, 'RKStorage'))
db.execute('CREATE TABLE IF NOT EXISTS catalystLocalStorage (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
h = json.loads(os.environ['HARNESS'])
db.execute('INSERT OR REPLACE INTO catalystLocalStorage (key, value) VALUES (?, ?)', ('zen-message.harness', json.dumps(h)))
db.execute('INSERT OR REPLACE INTO catalystLocalStorage (key, value) VALUES (?, ?)', ('zen-message.picked-contact', os.environ['FRIEND_ID']))
# Point a debug build without expo-dev-client at this Metro.
db.execute('INSERT OR REPLACE INTO catalystLocalStorage (key, value) VALUES (?, ?)', ('debug_http_host', 'localhost:' + os.environ['PORT']))
db.commit()
db.execute('PRAGMA wal_checkpoint(TRUNCATE)')
db.close()
PY
  "$ADB" push "$TMP/RKStorage" /data/local/tmp/RKStorage >/dev/null
  "$ADB" shell "run-as $BUNDLE sh -c 'mkdir -p databases && cp /data/local/tmp/RKStorage databases/RKStorage && rm -f databases/RKStorage-wal databases/RKStorage-shm'"
  "$ADB" shell rm -f /data/local/tmp/RKStorage
  # Debug builds fetch JS from Metro at debug_http_host (default localhost:8081).
  PREFS="$BUNDLE"_preferences.xml
  "$ADB" shell "run-as $BUNDLE sh -c 'mkdir -p shared_prefs; cat > shared_prefs/$PREFS'" <<XML
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
    <string name="debug_http_host">localhost:$PORT</string>
</map>
XML
  rm -rf "$TMP"
  log "seeded test sign-in for account $ACCOUNT"

  shot() { "$ADB" exec-out screencap -p > "$1"; }
  dump_ui() { "$ADB" shell uiautomator dump /sdcard/zen-ui.xml >/dev/null 2>&1 || true; "$ADB" exec-out cat /sdcard/zen-ui.xml 2>/dev/null || true; }
  dismiss_dev_menu() {
    local ui; ui="$(dump_ui)"
    if grep -q 'Continue' <<<"$ui" && grep -qiE 'developer menu|dev menu|runtime version|Tools' <<<"$ui"; then
      local b; b="$(grep -oE '<node[^>]*text="Continue"[^>]*>' <<<"$ui" | grep -oE 'bounds="\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]"' | head -1)"
      if [[ -n "$b" ]]; then
        read -r x1 y1 x2 y2 <<<"$(sed -E 's/bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]"/\1 \2 \3 \4/' <<<"$b")"
        "$ADB" shell input tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))
        log "dismissed developer menu intro"; sleep 2
      fi
    fi
  }
  launch
  sleep 12
  dismiss_dev_menu
  # Wait for the JS bundle and the test chat.
  for i in $(seq 1 30); do
    ui="$(dump_ui)"
    if grep -q "$FRIEND_NAME" <<<"$ui"; then break; fi
    if grep -q 'Continue with Google' <<<"$ui" && (( i > 6 )); then shot "$SHOT_DIR/fail-login.png"; fail "still on the login screen (see $SHOT_DIR/fail-login.png)"; fi
    sleep 3
  done
  grep -q "$FRIEND_NAME" <<<"$(dump_ui)" || { shot "$SHOT_DIR/fail-nochat.png"; fail "test chat with $FRIEND_NAME not visible (see $SHOT_DIR/fail-nochat.png)"; }
  log "signed in; test chat with $FRIEND_NAME is open"

  for a in "${ACTIONS[@]:-}"; do
    [[ -n "$a" ]] || continue
    case "$a" in
      shot:*) shot "$SHOT_DIR/${a#shot:}.png"; log "saved $SHOT_DIR/${a#shot:}.png" ;;
      tap:*) IFS=, read -r x y <<<"${a#tap:}"; "$ADB" shell input tap "$x" "$y"; sleep 1 ;;
      text:*) "$ADB" shell input text "$(sed 's/ /%s/g' <<<"${a#text:}")"; sleep 1 ;;
    esac
  done

  if [[ "$KEYBOARD" == 1 ]]; then
    ui="$(dump_ui)"
    b="$(grep -oE '<node[^>]*class="android.widget.EditText"[^>]*>' <<<"$ui" | grep -oE 'bounds="\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]"' | tail -1)"
    if [[ -n "$b" ]]; then
      read -r x1 y1 x2 y2 <<<"$(sed -E 's/bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]"/\1 \2 \3 \4/' <<<"$b")"
      "$ADB" shell input tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))
    else
      SIZE="$("$ADB" shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1)"
      "$ADB" shell input tap $(( ${SIZE%x*} * 45 / 100 )) $(( ${SIZE#*x} * 95 / 100 ))
    fi
    for _ in $(seq 1 6); do "$ADB" shell dumpsys input_method | grep -q 'mInputShown=true' && break; sleep 1; done
    if ! "$ADB" shell dumpsys input_method | grep -q 'mInputShown=true'; then
      # Tap again in case the first tap only dismissed a toast or the dev menu.
      "$ADB" shell input tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 )) 2>/dev/null || true
      for _ in $(seq 1 6); do "$ADB" shell dumpsys input_method | grep -q 'mInputShown=true' && break; sleep 1; done
    fi
    # The ATD image's keyboard app can come up without drawing; restarting it fixes that.
    if "$ADB" shell dumpsys SurfaceFlinger 2>/dev/null | grep -A1 'InputMethod#' | grep -q 'nothing to draw'; then
      log "keyboard window not drawing; restarting the keyboard app"
      "$ADB" shell am force-stop com.android.inputmethod.latin
      sleep 1
      "$ADB" shell monkey -p com.android.inputmethod.latin 1 >/dev/null 2>&1 || true
      sleep 2
      "$ADB" shell am start -n "$BUNDLE/.MainActivity" >/dev/null 2>&1
      sleep 4
      "$ADB" shell input tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 )) 2>/dev/null || "$ADB" shell input tap 300 2149
      sleep 3
    fi
    "$ADB" shell dumpsys input_method | grep -q 'mInputShown=true' && log "keyboard open" || log "WARN keyboard not detected"
    sleep 2
  fi
  shot "$SHOT"
  log "screenshot $SHOT"
  PW_LEFT="$("$ADB" exec-out run-as "$BUNDLE" cat databases/RKStorage 2>/dev/null | strings | grep -c '"password"' || true)"
  log "harness password left in storage: $PW_LEFT"
  exit 0
fi

if [[ "$PLATFORM" == ios ]]; then
  command -v xcrun >/dev/null || fail "iOS needs macOS"
  UDID="${SIM_UDID:-}"
  if [[ -z "$UDID" ]]; then
    UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone/ && /Booted/ {print $2; exit}')"
    [[ -n "$UDID" ]] || UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone/ && /Shutdown/ {print $2; exit}')"
  fi
  [[ -n "$UDID" ]] || fail "no iPhone simulator"
  xcrun simctl boot "$UDID" 2>/dev/null || true
  xcrun simctl bootstatus "$UDID" -b >/dev/null 2>&1 || true
  if [[ -n "$APP" ]]; then xcrun simctl install "$UDID" "$APP"; fi
  xcrun simctl get_app_container "$UDID" "$BUNDLE" >/dev/null 2>&1 || fail "ZenMessage.app not installed; pass --app"
  [[ "$FRESH" == 1 ]] && { xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true; }
  DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)"
  DIR="$DATA/Library/Application Support/$BUNDLE/RCTAsyncLocalStorage_V1"
  xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
  mkdir -p "$DIR"
  HARNESS="$HARNESS" FRIEND_ID="$FRIEND_ID" python3 - "$DIR" <<'PY'
import hashlib, json, os, sys
d = sys.argv[1]
m = os.path.join(d, 'manifest.json')
try: manifest = json.load(open(m))
except Exception: manifest = {}
for key, value in (('zen-message.harness', os.environ['HARNESS']), ('zen-message.picked-contact', os.environ['FRIEND_ID'])):
    if len(value) < 1024:
        manifest[key] = value
    else:
        open(os.path.join(d, hashlib.md5(key.encode()).hexdigest()), 'w').write(value)
        manifest[key] = None
json.dump(manifest, open(m, 'w'))
PY
  xcrun simctl spawn "$UDID" defaults write "$BUNDLE" RCT_jsLocation "localhost:$PORT" 2>/dev/null || true
  log "seeded test sign-in for account $ACCOUNT on $UDID"
  xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null
  sleep 15
  for a in "${ACTIONS[@]:-}"; do
    [[ -n "$a" ]] || continue
    case "$a" in shot:*) xcrun simctl io "$UDID" screenshot "$SHOT_DIR/${a#shot:}.png" >/dev/null ;; esac
  done
  if [[ "$KEYBOARD" == 1 ]]; then
    log "iOS: tap the composer yourself or pass --tap is Android-only; trying Maestro if installed"
    if command -v maestro >/dev/null 2>&1 || [[ -x "$HOME/.maestro/bin/maestro" ]]; then
      export PATH="$HOME/.maestro/bin:$PATH"
      printf 'appId: %s\n---\n- tapOn:\n    id: "composer-input"\n    optional: true\n' "$BUNDLE" > /tmp/zen-smoke-ios.yaml
    fi
  fi
  xcrun simctl io "$UDID" screenshot "$SHOT" >/dev/null
  log "screenshot $SHOT"
  exit 0
fi
fail "unknown platform $PLATFORM"
