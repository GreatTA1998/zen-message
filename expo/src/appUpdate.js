import { SNACKBAR_TIMING } from './snackbarTiming.js';
/** Updates download silently and apply on the next cold launch or at a safe moment (SilentUpdates). */
export const UPDATE_NOTICE_MS = SNACKBAR_TIMING.defaultVisibleMs;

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

export const swipeDismisses = (dy) => dy >= 48;
