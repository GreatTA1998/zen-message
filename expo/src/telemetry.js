import { NativeModules, Platform } from 'react-native';

const RING_MAX = 40;
const ring = [];
let uid = '';
let release = { app: '', build: '', updateId: '', channel: 'production' };
/** @type {null | { log?: Function, setAttribute?: Function, setUserId?: Function, recordError?: Function, crash?: Function }} */
let fake = null;

/** Test seam — never used in production. */
export function _setNativeForTests(n) { fake = n; }
export function _resetForTests() { ring.length = 0; uid = ''; fake = null; release = { app: '', build: '', updateId: '', channel: 'production' }; }
export function _ringForTests() { return ring.slice(); }

/**
 * Native Crashlytics only when RNFB is linked AND a DEFAULT Firebase app exists.
 * Any throw → null so Expo ErrorRecovery never SIGABRTs.
 */
function native() {
  if (fake) return fake;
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

export function releaseInfo(expo = {}, updates = {}, nativeBuild = '') {
  return {
    app: expo?.version ?? '',
    build: String(nativeBuild || expo?.ios?.buildNumber || expo?.android?.versionCode || ''),
    updateId: updates?.updateId ? String(updates.updateId) : '',
    channel: typeof updates?.channel === 'string' && updates.channel ? updates.channel : 'production',
  };
}

function currentRelease() {
  try {
    // eslint-disable-next-line global-require
    const Constants = require('expo-constants').default;
    // eslint-disable-next-line global-require
    const Updates = require('expo-updates');
    return releaseInfo(Constants?.expoConfig, Updates, Constants?.nativeBuildVersion);
  } catch {
    return releaseInfo();
  }
}

/** Stamp Crashlytics custom keys so every report knows build + OTA. */
export function installRelease(info = currentRelease()) {
  release = { ...info };
  try {
    const c = native();
    if (!c) return;
    c.setAttribute?.('app_version', release.app || '');
    c.setAttribute?.('native_build', release.build || '');
    c.setAttribute?.('update_id', release.updateId || 'embedded');
    c.setAttribute?.('update_channel', release.channel || 'production');
  } catch { /* never break boot */ }
}

/** Opaque Zen id only — never email / nickname / message content. */
export function setUser(id) {
  uid = id ? String(id) : '';
  try {
    const c = native();
    if (!c) return;
    c.setUserId(uid);
  } catch { /* never break boot */ }
}

export const setCrashUserId = setUser;

/** Critical-flow event → ring + Crashlytics breadcrumb. No PII fields. */
export function event(name, { ok = true, code = '', ms } = {}) {
  const row = {
    v: 1,
    name: String(name || 'event'),
    ok: Boolean(ok),
    code: code ? String(code).slice(0, 64) : '',
    ...(Number.isFinite(ms) ? { ms: Math.round(ms) } : {}),
    uid: uid || undefined,
    release: { ...release },
    t: Date.now(),
  };
  ring.push(row);
  if (ring.length > RING_MAX) ring.shift();
  try {
    const c = native();
    c?.log?.(JSON.stringify(row));
    c?.setAttribute?.('last_event', row.name);
    if (row.code) c?.setAttribute?.('last_code', row.code);
  } catch { /* ignore */ }
  return row;
}

/** Non-fatal JS error (ErrorBoundary / SafeMode / SignIn). */
export function recordError(error, jsErrorName = 'ErrorBoundary') {
  try {
    const code = (error && typeof error.code === 'string' && error.code) || jsErrorName;
    event(`error.${jsErrorName}`, { ok: false, code });
    const c = native();
    if (!c || !error) return;
    c.recordError(error instanceof Error ? error : new Error(String(error)), jsErrorName);
  } catch { /* never break SafeMode */ }
}

export const recordCrashError = recordError;

/** User-initiated paste for Elton (no message content). */
export function diagnosticsText() {
  const rel = `${release.app || '—'} (${release.build || '—'}) · ${release.updateId ? release.updateId.slice(0, 8) : 'embedded'} · ${release.channel || 'production'}`;
  const lines = [
    'Zen Message diagnostics',
    `release: ${rel}`,
    `uid: ${uid || '—'}`,
    'events:',
  ];
  for (const e of ring.slice(-20)) {
    lines.push(`${new Date(e.t).toISOString()} ${e.name} ok=${e.ok}${e.code ? ` ${e.code}` : ''}${e.ms != null ? ` ${e.ms}ms` : ''}`);
  }
  return lines.join('\n');
}

/** Manual fatal for release TestFlight verification. */
export function crashTest() {
  const c = native();
  if (!c) throw new Error('crash_test');
  c.crash();
}
