import { NativeModules, Platform } from 'react-native';

/**
 * Native Crashlytics only when RNFB is linked AND a DEFAULT Firebase app exists.
 * Old TF binaries lack RNFB; build-16 can have RNFB without FirebaseApp.configure().
 * Any throw → no-op so Expo ErrorRecovery never SIGABRTs the process.
 */
function native() {
  if (Platform.OS === 'web' || !NativeModules.RNFBAppModule) return null;
  try {
    // eslint-disable-next-line global-require
    const { apps } = require('@react-native-firebase/app');
    if (!apps?.length) return null;
    // eslint-disable-next-line global-require
    return require('@react-native-firebase/crashlytics').default();
  } catch {
    return null;
  }
}

/** Opaque 3-char person id only — never email, nickname, or message content. */
export function setCrashUserId(id) {
  try {
    const c = native();
    if (!c) return;
    if (id) c.setUserId(String(id));
    else c.setUserId('');
  } catch { /* never break boot */ }
}

/** Non-fatal JS error (ErrorBoundary / SafeMode path). */
export function recordCrashError(error, jsErrorName = 'ErrorBoundary') {
  try {
    const c = native();
    if (!c || !error) return;
    c.recordError(error instanceof Error ? error : new Error(String(error)), jsErrorName);
  } catch { /* never break SafeMode */ }
}

/** Manual fatal for release TestFlight verification (hidden gesture / env). */
export function crashTest() {
  const c = native();
  if (!c) throw new Error('crash_test');
  c.crash();
}
