import { NativeModules, Platform } from 'react-native';

/** Lazy native Crashlytics — skip require when RNFB native module is absent (old TestFlight). */
function native() {
  if (Platform.OS === 'web' || !NativeModules.RNFBAppModule) return null;
  try {
    // eslint-disable-next-line global-require
    return require('@react-native-firebase/crashlytics').default();
  } catch {
    return null;
  }
}

/** Opaque 3-char person id only — never email, nickname, or message content. */
export function setCrashUserId(id) {
  const c = native();
  if (!c) return;
  try {
    if (id) c.setUserId(String(id));
    else c.setUserId('');
  } catch { /* never break boot */ }
}

/** Non-fatal JS error (ErrorBoundary / SafeMode path). */
export function recordCrashError(error, jsErrorName = 'ErrorBoundary') {
  const c = native();
  if (!c || !error) return;
  try {
    c.recordError(error instanceof Error ? error : new Error(String(error)), jsErrorName);
  } catch { /* never break SafeMode */ }
}

/** Manual fatal for release TestFlight verification (hidden gesture / env). */
export function crashTest() {
  const c = native();
  if (!c) throw new Error('crash_test');
  c.crash();
}
