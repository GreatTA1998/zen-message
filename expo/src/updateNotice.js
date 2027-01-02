export const UPDATE_CHECK_TIMEOUT_MS = 5000;
export const FOREGROUND_UPDATE_CHECK_MS = 60 * 1000;
export const FAILED_UPDATE_CHECK_RETRY_MS = 10 * 1000;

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

/** Launch already checks natively. Foreground returns can check immediately; periodic checks are throttled, and failed checks retry sooner. */
export function createForegroundUpdateChecker(updates, { now = Date.now, onPending } = {}) {
  let lastCheck = now();
  let running = false;
  let retrySoon = false;
  return async function checkOnForeground(state = {}, { immediate = false } = {}) {
    try {
      const time = now();
      if (running || (!immediate && time >= lastCheck && time - lastCheck < (retrySoon ? FAILED_UPDATE_CHECK_RETRY_MS : FOREGROUND_UPDATE_CHECK_MS))) return 'skipped';
      if (!updates.isEnabled || typeof updates.checkForUpdateAsync !== 'function' || typeof updates.fetchUpdateAsync !== 'function') return 'skipped';
      // Android serializes update operations; don't queue another check behind a healthy one.
      if ((state.isChecking || state.isDownloading) && !state.timedOut) return 'skipped';
      if (state.isRestarting) return 'skipped';
      lastCheck = time;
      running = true;
      try {
        const result = await runUpdateCheck(updates, { onPending, pendingId: state.pendingId });
        retrySoon = result === 'error' || result === 'timeout';
        return result;
      } finally {
        running = false;
      }
    } catch {
      running = false;
      return 'error';
    }
  };
}
