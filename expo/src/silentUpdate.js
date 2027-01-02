import { clearExternalHandoff, isExternalFlowActive } from './externalFlow.js';

/** The error screen's self-heal gives up after this long. */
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
 * Safe-moment decision. Reload whenever the app comes back to the foreground, an update is downloaded and
 * pending, and this update was not already auto-applied. Never while the app is in use, when there is an unsent draft or an open picker or menu, or when
 * returning from a system flow the app launched itself.
 */
export function shouldAutoReloadOnForeground({ returned, externalFlowActive = false, hasDraft = false, overlayOpen = false, pendingId, lastAutoReloadId, platform = 'ios' } = {}) {
  if (platform === 'web') return false;
  if (!returned) return false;
  if (!pendingId) return false;
  if (externalFlowActive || hasDraft || overlayOpen) return false;
  if (sameId(pendingId, lastAutoReloadId)) return false;
  return true;
}

/** Tracks each stay away from the foreground and remembers whether a system flow caused it. */
export function createBackgroundTracker() {
  let previous = 'active';
  let externalFlowActive = false;
  return {
    /** Feed each AppState change; returns { returned, externalFlowActive }. */
    change(next) {
      const wasActive = previous === 'active';
      previous = next;
      if (next !== 'active') {
        if (wasActive) externalFlowActive = false;
        if (isExternalFlowActive()) externalFlowActive = true;
        clearExternalHandoff();
        return { returned: false, externalFlowActive };
      }
      if (!wasActive && next === 'active') {
        const exempt = externalFlowActive || isExternalFlowActive();
        externalFlowActive = false;
        return { returned: true, externalFlowActive: exempt };
      }
      return { returned: false, externalFlowActive: false };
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
const updateBlockers = new Set();

/** Mounted chats and composers register what would be lost or interrupted by an automatic reload. */
export function registerUpdateBlocker(reader) {
  const entry = { reader };
  updateBlockers.add(entry);
  return () => { updateBlockers.delete(entry); };
}

export function currentUpdateBlockers() {
  const result = { hasDraft: false, overlayOpen: false };
  for (const { reader } of updateBlockers) {
    try {
      const state = reader() || {};
      result.hasDraft ||= Boolean(state.hasDraft);
      result.overlayOpen ||= Boolean(state.overlayOpen);
    } catch {
      result.overlayOpen = true; // Do not reload if the current state cannot be read.
    }
  }
  return result;
}

export function shouldShowUpdatePrompt({ pendingId, dismissedId, platform = 'ios' } = {}) {
  return platform !== 'web' && Boolean(pendingId) && !sameId(pendingId, dismissedId);
}

let promptVisible = false;
const promptListeners = new Set();
export const isUpdatePromptVisible = () => promptVisible;
export function subscribeUpdatePrompt(listener) {
  promptListeners.add(listener);
  return () => { promptListeners.delete(listener); };
}
export function setUpdatePromptVisible(visible) {
  if (promptVisible === visible) return;
  promptVisible = visible;
  for (const listener of promptListeners) listener();
}

export async function autoReload(updates, { pendingId, storage, snapshot, manual = false, canReload } = {}) {
  if (!pendingId) return false;
  const last = await readKey(storage, AUTO_RELOAD_KEY);
  if (!manual && sameId(last, pendingId)) return false;
  if (canReload && !canReload()) return false;
  const recorded = await writeKey(storage, AUTO_RELOAD_KEY, pendingId);
  if (!recorded && !manual) return false;
  if (snapshot) await writeKey(storage, RESTORE_KEY, JSON.stringify({ ...snapshot, at: Date.now() }));
  try {
    if (canReload && !canReload()) throw new Error('Reload no longer safe');
    await updates.reloadAsync();
    return true;
  } catch {
    // reloadAsync rejected, so this runtime is still alive: allow another attempt on a later return.
    // A new update that loads and then crashes keeps its record, which prevents a reload loop.
    if (recorded) {
      try {
        if (last == null) await storage.removeItem(AUTO_RELOAD_KEY);
        else await storage.setItem(AUTO_RELOAD_KEY, last);
      } catch { /* manual Restart now remains available */ }
    }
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

/** Settings row label: "Up to date · 1.0.5". The installed-version line below shows the update id. */
export function settingsUpdateLabel(version) {
  return `Up to date · ${version || '—'}`;
}

/** Settings row: a downloaded update offers an immediate restart; otherwise the row only shows its status. */
export function settingsUpdateRow({ updates = {}, version, updateId, embedded = false, status = null, platform = 'ios' } = {}) {
  if (platform !== 'web' && pendingUpdateId(updates)) {
    return {
      ready: true,
      text: status?.phase === 'restart-failed' ? status.text : 'Update ready',
      action: 'Restart now',
    };
  }
  if (platform !== 'web' && updates?.isDownloading) {
    return { ready: false, text: downloadLabel(updates.downloadProgress), action: null };
  }
  const text = status?.text || settingsUpdateLabel(version);
  return { ready: false, text, action: null };
}

export function downloadLabel(progress) {
  if (typeof progress === 'number' && Number.isFinite(progress) && progress > 0) {
    return 'Downloading… ' + Math.min(100, Math.floor(progress * 100)) + '%';
  }
  return 'Downloading…';
}

export const ANNOUNCED_UPDATE_KEY = 'zen-message.announced-update';

/** Returns a one-time notice for a newly running OTA update. Embedded fresh installs stay quiet. */
export async function claimUpdatedNotice(updates, storage, platform = 'ios', fallbackTitle = '') {
  if (platform === 'web' || !updates?.isEnabled) return null;
  try {
    const embedded = updates.isEmbeddedLaunch || !updates.updateId;
    const id = embedded ? 'built-in' : String(updates.updateId).toLowerCase();
    const previous = await storage.getItem(ANNOUNCED_UPDATE_KEY);
    if (previous === id) return null;
    await storage.setItem(ANNOUNCED_UPDATE_KEY, id);
    if (embedded && !previous) return null;
    const title = updates.manifest?.extra?.expoClient?.extra?.updateTitle;
    const description = (typeof title === 'string' ? title.trim() : '') || fallbackTitle.trim();
    return description ? 'Updated · ' + description : 'Updated';
  } catch {
    return null;
  }
}
