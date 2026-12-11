import { NativeModules, Platform } from 'react-native';

let uid = '', last = '', release = { label: '' }, fake = null;

export function _setNativeForTests(n) { fake = n; }
export function _resetForTests() { uid = ''; last = ''; fake = null; release = { label: '' }; }

function native() {
  if (fake) return fake;
  if (Platform.OS === 'web' || !NativeModules.RNFBAppModule) return null;
  try {
    // eslint-disable-next-line global-require
    const { getApps } = require('@react-native-firebase/app');
    if (!getApps()?.length) return null;
    // eslint-disable-next-line global-require
    return require('@react-native-firebase/crashlytics').default();
  } catch { return null; }
}

/** Crashlytics keys + cached notice label (from runningLabel). */
export function installRelease({ app = '', build = '', updateId = '', channel = 'production', label = '' } = {}) {
  release = { label };
  try {
    const c = native();
    if (!c) return;
    c.setAttribute('app_version', app);
    c.setAttribute('native_build', String(build));
    c.setAttribute('update_id', updateId || 'embedded');
    c.setAttribute('update_channel', channel);
  } catch { /* boot-safe */ }
}

export function setCrashUserId(id) {
  uid = id ? String(id) : '';
  try { native()?.setUserId(uid); } catch { /* boot-safe */ }
}

export function event(name, { ok = true, code = '', ms } = {}) {
  last = `${name} ok=${Boolean(ok)}${code ? ` ${code}` : ''}${Number.isFinite(ms) ? ` ${Math.round(ms)}ms` : ''}`;
  try { native()?.log?.(last); } catch { /* ignore */ }
  return last;
}

export function recordCrashError(error, jsErrorName = 'ErrorBoundary') {
  try {
    event(`error.${jsErrorName}`, { ok: false, code: error?.code || jsErrorName });
    const c = native();
    if (!c || !error) return;
    c.recordError(error instanceof Error ? error : new Error(String(error)), jsErrorName);
  } catch { /* SafeMode-safe */ }
}

export function withDiag(notice) {
  if (!notice) return '';
  if (!release.label) return notice;
  const base = String(notice).replace(/\.\s*$/, '');
  return base.includes(release.label) ? `${base}.` : `${base} · ${release.label}.`;
}

export function diagnosticsText() {
  return `Zen Message diagnostics\nrelease: ${release.label || '—'}\nuid: ${uid || '—'}\nlast: ${last || '—'}`;
}

export function crashTest() {
  const c = native();
  if (!c) throw new Error('crash_test');
  c.crash();
}
