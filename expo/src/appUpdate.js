/** Native ON_LOAD applies. JS only observes. Gate token: force-quit. */
export const APPLIED_UPDATE_KEY = 'zen-message.applied-update';
export const UPDATE_NOTICE_MS = 5000;
export const updateTitle = (manifest) => String(manifest?.extra?.expoClient?.extra?.updateTitle || '').trim();

export function runningLabel(expo, createdAt, updateId, nativeBuild) {
  const d = createdAt instanceof Date ? createdAt : createdAt ? new Date(createdAt) : null;
  const when = d && !Number.isNaN(+d)
    ? d.toLocaleString('en-US', { timeZone: 'Asia/Taipei', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).replace(',', '')
    : null;
  const build = nativeBuild ?? expo?.ios?.buildNumber ?? String(expo?.android?.versionCode ?? '—');
  return [`${expo?.version ?? '—'} (${build})`, when, updateId ? String(updateId).slice(0, 8) : 'embedded'].filter(Boolean).join(' · ');
}

export function bannerFromNative({
  updateId, isEmbeddedLaunch, lastSeenId, label, title = '',
  isChecking = false, isDownloading = false, isUpdatePending = false,
}) {
  const named = title ? `${title}. ` : '';
  if (updateId && !isEmbeddedLaunch && updateId !== lastSeenId) {
    return { kind: 'applied', text: `${named}Updated to ${label}.`, ms: UPDATE_NOTICE_MS, spin: false };
  }
  if (isUpdatePending) return { kind: 'pending', text: `${title || 'Update downloaded'}. Force-quit and reopen the app to apply it.`, ms: null, spin: false };
  if (isDownloading) return { kind: 'downloading', text: `${named}Downloading update…`, ms: null, spin: true };
  if (isChecking) return { kind: 'checking', text: 'Checking for update…', ms: null, spin: true };
  return null;
}

export const swipeDismisses = (dy) => dy >= 48;
export const snackbarBottom = (keyboardInset = 0) => 96 + Math.max(0, keyboardInset);
