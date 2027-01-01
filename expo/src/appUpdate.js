import { downloadText } from './updateNotice.js';
/** Checks run natively on launch and on foreground. A downloaded update applies on the next cold launch or when the user taps the pending banner (UpdateBanner only). */
export const APPLIED_UPDATE_KEY = 'zen-message.applied-update';
export const UPDATE_NOTICE_MS = 5000;
/** The "Updated: …" notice lingers longer so people can read what changed. */
export const APPLIED_UPDATE_NOTICE_MS = 7500;
export const updateTitle = (manifest) => String(manifest?.extra?.expoClient?.extra?.updateTitle || '').trim();

/** Version, native build, update date (Asia/Taipei) and short update hash for the menu diagnostics. */
export function releaseFacts(expo, createdAt, updateId, nativeBuild) {
  const d = createdAt instanceof Date ? createdAt : createdAt ? new Date(createdAt) : null;
  const when = d && !Number.isNaN(+d)
    ? d.toLocaleString('en-US', { timeZone: 'Asia/Taipei', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).replace(',', '')
    : null;
  const build = nativeBuild ?? expo?.ios?.buildNumber ?? String(expo?.android?.versionCode ?? '—');
  return { version: expo?.version ?? '—', build, when, hash: updateId ? String(updateId).slice(0, 8) : 'embedded' };
}
export function runningLabel(...args) {
  const f = releaseFacts(...args);
  return [`${f.version} (${f.build})`, f.when, f.hash].filter(Boolean).join(' · ');
}

export function bannerFromNative({
  updateId, isEmbeddedLaunch, lastSeenId, title = '',
  isChecking = false, isDownloading = false, isUpdatePending = false, downloadProgress,
}) {
  if (updateId && !isEmbeddedLaunch && updateId !== lastSeenId) {
    return { kind: 'applied', text: title ? `Updated: ${title}` : 'App updated.', ms: APPLIED_UPDATE_NOTICE_MS, spin: false };
  }
  if (isUpdatePending) return { kind: 'pending', text: 'Update ready', action: 'restart', ms: null, spin: false };
  if (isDownloading) return { kind: 'downloading', text: `${title ? title + '. ' : ''}${downloadText(downloadProgress)}`, ms: null, spin: true };
  if (isChecking) return { kind: 'checking', text: 'Checking for update…', ms: null, spin: true };
  return null;
}

/** Accessibility hint on the pending banner's Restart button (the gate checks the copy still offers tap to restart). */
export const RESTART_HINT = 'Tap to restart';
export const swipeDismisses = (dy) => dy >= 48;
