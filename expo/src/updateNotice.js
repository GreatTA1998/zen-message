export const UPDATE_CHECK_TIMEOUT_MS = 5000;
export const UPDATE_DOWNLOAD_STALL_MS = 60000;
export const FOREGROUND_UPDATE_CHECK_MS = 10 * 60 * 1000;
export const UPDATE_DISMISS_MS = 60 * 60 * 1000;

const sameId = (a, b) => Boolean(a && b && String(a).toLowerCase() === String(b).toLowerCase());

/** The caller stops waiting after five seconds; an unfinished download continues and still reports a ready update. */
export function runUpdateCheck(updates, { onPending, pendingId } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (status) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(status);
    };
    const timer = setTimeout(() => finish('timeout'), UPDATE_CHECK_TIMEOUT_MS);
    (async () => {
      try {
        const result = await updates.checkForUpdateAsync();
        if (!result?.isAvailable && !result?.isRollBackToEmbedded) { finish('none'); return; }
        if (sameId(pendingId, result.manifest?.id)) { finish('ready'); return; }
        const fetched = await updates.fetchUpdateAsync();
        if (fetched?.isNew || fetched?.isRollBackToEmbedded) {
          onPending?.(fetched);
          finish('ready');
        } else finish('none');
      } catch {
        finish('error');
      }
    })();
  });
}

/** Launch already checks natively. Each later foreground checks at most once per ten minutes. */
export function createForegroundUpdateChecker(updates, { now = Date.now, onPending } = {}) {
  let lastCheck = now();
  let running = false;
  return async function checkOnForeground(state = {}) {
    try {
      const time = now();
      if (running || (time >= lastCheck && time - lastCheck < FOREGROUND_UPDATE_CHECK_MS)) return 'skipped';
      if (!updates.isEnabled || typeof updates.checkForUpdateAsync !== 'function' || typeof updates.fetchUpdateAsync !== 'function') return 'skipped';
      // Android serializes update operations; don't queue another check behind a healthy one.
      if ((state.isChecking || state.isDownloading) && !state.timedOut) return 'skipped';
      if (state.isRestarting) return 'skipped';
      lastCheck = time;
      running = true;
      try {
        return await runUpdateCheck(updates, { onPending, pendingId: state.pendingId });
      } finally {
        running = false;
      }
    } catch {
      running = false;
      return 'error';
    }
  };
}

export function dismissNotice(banner, pendingKey) {
  if (!banner || banner.kind === 'applied') return null;
  return { kind: banner.kind, key: banner.kind === 'pending' ? pendingKey : null };
}

export function isNoticeDismissed(dismissed, banner, pendingKey) {
  if (!dismissed || !banner || dismissed.kind !== banner.kind) return false;
  return banner.kind !== 'pending' || dismissed.key === pendingKey;
}

/** Dismissal is memory-only: returning to the app or relaunching offers a pending update again. */
export function noticeOnForeground(dismissed) {
  return dismissed?.kind === 'pending' ? null : dismissed;
}

export function downloadText(progress) {
  if (typeof progress === 'number' && Number.isFinite(progress) && progress > 0) {
    return 'Downloading update… ' + Math.min(100, Math.floor(progress * 100)) + '%';
  }
  return 'Downloading update…';
}
