/** Pure OTA banner copy from read-only native state. Native ON_LOAD applies; JS never triggers apply/check/fetch (#101/#102). */
export const APPLIED_UPDATE_KEY = 'zen-message.applied-update';
export const UPDATE_NOTICE_MS = 5000;
export const UPDATE_EXPLAIN =
  'A downloaded update applies only after you fully close and reopen the app. This line shows which update is running now.';

export const appBuildLine = (version, buildNumber, updateId) =>
  `Version ${version} · build ${buildNumber} · update ${updateId ? String(updateId).slice(0, 8) : 'embedded'}`;

/** Priority: applied > pending > downloading > checking > null (idle). */
export function bannerFromNative({
  updateId, isEmbeddedLaunch, lastSeenId,
  isChecking = false, isDownloading = false, isUpdatePending = false,
}) {
  if (updateId && !isEmbeddedLaunch && updateId !== lastSeenId) {
    return { kind: 'applied', text: "Updated. You're on the latest version.", ms: UPDATE_NOTICE_MS, spin: false };
  }
  if (isUpdatePending) {
    return { kind: 'pending', text: 'Update downloaded. Close and reopen the app to apply it.', ms: null, spin: false };
  }
  if (isDownloading) return { kind: 'downloading', text: 'Downloading update…', ms: null, spin: true };
  if (isChecking) return { kind: 'checking', text: 'Checking for update…', ms: null, spin: true };
  return null;
}

export const swipeDismisses = (dy) => dy >= 48;
export const snackbarBottom = (keyboardInset = 0) => 96 + Math.max(0, keyboardInset);
