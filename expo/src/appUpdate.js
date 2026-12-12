/** Pure OTA banner copy from read-only native state. Native ON_LOAD applies; JS never triggers apply/check/fetch (#101/#102). */
export const APPLIED_UPDATE_KEY = 'zen-message.applied-update';
export const UPDATE_NOTICE_MS = 5000;
export const UPDATE_EXPLAIN =
  'A downloaded update applies only after you force-quit and reopen the app. This line shows which update is running now.';

/** Same id in banner + account menu. No EAS seq counter — version/build + Taipei createdAt + 8-char updateId. */
export function runningLabel(expo, createdAt, updateId, nativeBuild) {
  const d = createdAt instanceof Date ? createdAt : createdAt ? new Date(createdAt) : null;
  const when = d && !Number.isNaN(+d)
    ? d.toLocaleString('en-US', { timeZone: 'Asia/Taipei', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).replace(',', '')
    : null;
  const build = nativeBuild ?? expo?.ios?.buildNumber ?? String(expo?.android?.versionCode ?? '—');
  return [`${expo?.version ?? '—'} (${build})`, when, updateId ? String(updateId).slice(0, 8) : 'embedded'].filter(Boolean).join(' · ');
}

/** Pending update title from the downloaded manifest (expo extra). Missing → ''. */
export function titleFromManifest(manifest) {
  const t = manifest?.extra?.expoClient?.extra?.updateTitle;
  return typeof t === 'string' ? t.trim() : '';
}

/** Priority: applied > pending > downloading > checking > null (idle). */
export function bannerFromNative({
  updateId, isEmbeddedLaunch, lastSeenId, label, title = '',
  isChecking = false, isDownloading = false, isUpdatePending = false,
}) {
  if (updateId && !isEmbeddedLaunch && updateId !== lastSeenId) {
    return { kind: 'applied', text: `Updated to ${label}.`, ms: UPDATE_NOTICE_MS, spin: false };
  }
  if (isUpdatePending) return { kind: 'pending', text: title ? `${title}. Force-quit and reopen the app to apply it.` : 'Update downloaded. Force-quit and reopen the app to apply it.', ms: null, spin: false };
  if (isDownloading) return { kind: 'downloading', text: 'Downloading update…', ms: null, spin: true };
  if (isChecking) return { kind: 'checking', text: 'Checking for update…', ms: null, spin: true };
  return null;
}

export const swipeDismisses = (dy) => dy >= 48;
export const snackbarBottom = (keyboardInset = 0) => 96 + Math.max(0, keyboardInset);
