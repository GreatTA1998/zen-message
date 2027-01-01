/** Returning to the app after at least this long away is a safe moment to apply a downloaded update. */
export const SAFE_BACKGROUND_MS = 30 * 1000;
/** Settings "Check now" and the error screen's self-heal give up after this long. */
export const MANUAL_UPDATE_TIMEOUT_MS = 15 * 1000;
export const SELF_HEAL_TIMEOUT_MS = 15 * 1000;
/** Last update id an automatic reload (safe moment or self-heal) launched into, so one update reloads at most once. */
export const AUTO_RELOAD_KEY = 'zen-message.auto-reloaded-update';
/** Where the user was (open chat, panel, scroll offset) saved just before an automatic reload. */
export const RESTORE_KEY = 'zen-message.update-restore';
export const RESTORE_MAX_AGE_MS = 5 * 60 * 1000;
export const ROLLBACK_ID = 'rollback-to-embedded';

export const sameId = (a, b) => Boolean(a && b && String(a).toLowerCase() === String(b).toLowerCase());

/** Id of the downloaded update waiting to launch, or null when nothing is pending. */
export function pendingUpdateId({ isUpdatePending, downloadedUpdate } = {}) {
  if (!isUpdatePending) return null;
  if (downloadedUpdate?.updateId) return String(downloadedUpdate.updateId);
  return downloadedUpdate?.type === 'rollback' ? ROLLBACK_ID : 'pending';
}

/**
 * Safe-moment decision. Reload only when the app comes back to the foreground after a real stay in the
 * background (>= 30 s), an update is downloaded and pending, and this update was not already auto-applied.
 * Never while the app is in use.
 */
export function shouldAutoReloadOnForeground({ returned, backgroundMs, pendingId, lastAutoReloadId, platform = 'ios' } = {}) {
  if (platform === 'web') return false;
  if (!returned) return false;
  if (!pendingId) return false;
  if (!Number.isFinite(backgroundMs) || backgroundMs < SAFE_BACKGROUND_MS) return false;
  if (sameId(pendingId, lastAutoReloadId)) return false;
  return true;
}

/** Tracks how long the app stayed away from the foreground. */
export function createBackgroundTracker({ now = Date.now } = {}) {
  let previous = 'active';
  let leftAt = null;
  return {
    /** Feed each AppState change; returns { returned, backgroundMs }. */
    change(next) {
      const wasActive = previous === 'active';
      previous = next;
      if (wasActive && next !== 'active') { leftAt = now(); return { returned: false, backgroundMs: 0 }; }
      if (!wasActive && next === 'active') {
        const backgroundMs = leftAt == null ? 0 : Math.max(0, now() - leftAt);
        leftAt = null;
        return { returned: true, backgroundMs };
      }
      return { returned: false, backgroundMs: 0 };
    },
  };
}

/** Id a finished download would launch into, or null when the download brought nothing new. */
export function fetchedUpdateId(fetched) {
  if (fetched?.isNew) return String(fetched.manifest?.id || 'new');
  if (fetched?.isRollBackToEmbedded) return ROLLBACK_ID;
  return null;
}

/** Self-heal decision: reload only into an update different from the running one and not already tried. */
export function shouldSelfHealReload({ fetchedId, runningId, lastAutoReloadId, platform = 'ios' } = {}) {
  if (platform === 'web') return false;
  if (!fetchedId) return false;
  if (sameId(fetchedId, runningId)) return false;
  if (sameId(fetchedId, lastAutoReloadId)) return false;
  return true;
}

/**
 * Error-screen self-heal: check and download the latest update (bounded by SELF_HEAL_TIMEOUT_MS), then
 * reload into it at most once per update id. Resolves 'reloading' | 'none' | 'timeout' | 'error'.
 */
export function selfHeal(updates, { storage, runningId, platform = 'ios', timeoutMs = SELF_HEAL_TIMEOUT_MS, beforeReload } = {}) {
  if (platform === 'web' || !updates?.isEnabled) return Promise.resolve('none');
  return new Promise((resolve) => {
    let settled = false;
    const finish = (status) => { if (!settled) { settled = true; clearTimeout(timer); resolve(status); } };
    const timer = setTimeout(() => finish('timeout'), timeoutMs);
    (async () => {
      try {
        const check = await updates.checkForUpdateAsync();
        let fetchedId = null;
        if (check?.isAvailable) fetchedId = String(check.manifest?.id || 'new');
        else if (check?.isRollBackToEmbedded) fetchedId = ROLLBACK_ID;
        if (!fetchedId) { finish('none'); return; }
        const lastAutoReloadId = await readKey(storage, AUTO_RELOAD_KEY);
        if (!shouldSelfHealReload({ fetchedId, runningId, lastAutoReloadId, platform })) { finish('none'); return; }
        const fetched = await updates.fetchUpdateAsync();
        // isNew is false when the update was already downloaded earlier; it is still launchable.
        const downloadedId = fetchedUpdateId(fetched) || (fetched?.manifest?.id ? String(fetched.manifest.id) : fetchedId);
        if (!downloadedId || !shouldSelfHealReload({ fetchedId: downloadedId, runningId, lastAutoReloadId, platform })) { finish('none'); return; }
        if (settled) return; // timed out: the download stays pending and applies at the next safe moment
        // Record before reloading: if the fix is itself broken, the next error screen must not loop.
        if (!(await writeKey(storage, AUTO_RELOAD_KEY, downloadedId))) { finish('error'); return; }
        finish('reloading');
        try { await beforeReload?.(); } catch { /* restore state is best effort */ }
        await updates.reloadAsync();
      } catch {
        finish('error');
      }
    })();
  });
}

async function readKey(storage, key) {
  try { return (await storage?.getItem(key)) ?? null; } catch { return null; }
}
async function writeKey(storage, key, value) {
  try { await storage.setItem(key, value); return true; } catch { return false; }
}

/**
 * Safe-moment reload. Records the update id first (once per id), saves where the user was, then reloads.
 * Resolves true when a reload was requested.
 */
export async function autoReload(updates, { pendingId, storage, snapshot } = {}) {
  if (!pendingId) return false;
  const last = await readKey(storage, AUTO_RELOAD_KEY);
  if (sameId(last, pendingId)) return false;
  if (!(await writeKey(storage, AUTO_RELOAD_KEY, pendingId))) return false;
  if (snapshot) await writeKey(storage, RESTORE_KEY, JSON.stringify({ ...snapshot, at: Date.now() }));
  try {
    await updates.reloadAsync();
    return true;
  } catch {
    return false;
  }
}

/** Reads and clears the saved place, ignoring stale or malformed entries. */
export async function takeRestoreSnapshot(storage, { now = Date.now } = {}) {
  try {
    const raw = await storage?.getItem(RESTORE_KEY);
    if (!raw) return null;
    await storage.removeItem(RESTORE_KEY);
    const snap = JSON.parse(raw);
    if (!snap || typeof snap !== 'object') return null;
    if (!Number.isFinite(snap.at) || now() - snap.at > RESTORE_MAX_AGE_MS) return null;
    return snap;
  } catch {
    return null;
  }
}

// ChatScreen registers a getter for its current place; the reload paths read it just before reloading.
let placeReader = null;
export function registerPlaceReader(fn) {
  placeReader = fn;
  return () => { if (placeReader === fn) placeReader = null; };
}
export function currentPlace() {
  try { return placeReader ? placeReader() : null; } catch { return null; }
}

/** Settings row label: "Up to date · 1.0.5 (2b8f7a19)". */
export function settingsUpdateLabel(version, updateId) {
  const short = updateId ? String(updateId).slice(0, 8) : 'embedded';
  return `Up to date · ${version || '—'} (${short})`;
}

export function downloadLabel(progress) {
  if (typeof progress === 'number' && Number.isFinite(progress) && progress > 0) {
    return 'Downloading… ' + Math.min(100, Math.floor(progress * 100)) + '%';
  }
  return 'Downloading…';
}

/**
 * Settings "Check now": Checking… → Downloading… → Updating… and reload (the user asked), or "Up to date".
 * Gives up with "Couldn't check, try again later" after MANUAL_UPDATE_TIMEOUT_MS. `report(state)` receives
 * { phase, text }.
 */
export function checkNow(updates, { report = () => {}, platform = 'ios', pendingId = null, timeoutMs = MANUAL_UPDATE_TIMEOUT_MS, beforeReload } = {}) {
  if (platform === 'web' || !updates?.isEnabled || typeof updates.checkForUpdateAsync !== 'function') {
    report({ phase: 'done', text: 'Up to date' });
    return Promise.resolve('none');
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (status, text) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (text) report({ phase: 'done', text });
      resolve(status);
    };
    const timer = setTimeout(() => finish('timeout', "Couldn't check, try again later"), timeoutMs);
    const reload = async (id) => {
      if (settled) return;
      report({ phase: 'updating', text: 'Updating…' });
      clearTimeout(timer);
      settled = true;
      try { await beforeReload?.(); } catch { /* best effort */ }
      try { await updates.reloadAsync(); resolve('reloading'); } catch { report({ phase: 'done', text: "Couldn't check, try again later" }); resolve('error'); }
    };
    (async () => {
      try {
        if (pendingId) { await reload(pendingId); return; }
        report({ phase: 'checking', text: 'Checking…' });
        const check = await updates.checkForUpdateAsync();
        if (!check?.isAvailable && !check?.isRollBackToEmbedded) { finish('none', 'Up to date'); return; }
        if (settled) return;
        report({ phase: 'downloading', text: downloadLabel() });
        const fetched = await updates.fetchUpdateAsync();
        const id = fetchedUpdateId(fetched);
        if (!id) { finish('none', 'Up to date'); return; }
        await reload(id);
      } catch {
        finish('error', "Couldn't check, try again later");
      }
    })();
  });
}
