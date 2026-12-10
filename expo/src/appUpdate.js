/** OTA banner from read-only native expo-updates state. Native ON_LOAD applies; JS never triggers apply/check/fetch (#101/#102). */
export const APPLIED_UPDATE_KEY = 'zen-message.applied-update';
export const UPDATE_NOTICE_MS = 5000;
export const COPY = Object.freeze({
  checking: 'Checking for update…',
  downloading: 'Downloading update…',
  pending: 'Update downloaded. Close and reopen the app to apply it.',
  applied: "Updated. You're on the latest version.",
});
export const UPDATE_EXPLAIN =
  'A downloaded update applies only after you fully close and reopen the app. This line shows which update is running now.';

export const shortUpdateId = (id) => (id ? String(id).slice(0, 8) : 'embedded');
export const appIdentity = ({ version, buildNumber, updateId }) => ({
  line: `Version ${version} · build ${buildNumber} · update ${shortUpdateId(updateId)}`,
  explain: UPDATE_EXPLAIN,
});

/** Priority: applied > pending > downloading > checking > idle. */
export function bannerFromNative({
  updateId, isEmbeddedLaunch, lastSeenId,
  isChecking = false, isDownloading = false, isUpdatePending = false,
}) {
  if (updateId && !isEmbeddedLaunch && updateId !== lastSeenId) {
    return { kind: 'applied', text: COPY.applied, persistent: false, showSpinner: false };
  }
  if (isUpdatePending) return { kind: 'pending', text: COPY.pending, persistent: true, showSpinner: false };
  if (isDownloading) return { kind: 'downloading', text: COPY.downloading, persistent: true, showSpinner: true };
  if (isChecking) return { kind: 'checking', text: COPY.checking, persistent: true, showSpinner: true };
  return { kind: 'idle', text: null, persistent: false, showSpinner: false };
}

export const swipeDismisses = (dy) => dy >= 48;
export const snackbarBottom = (keyboardInset = 0) => 96 + Math.max(0, keyboardInset);
