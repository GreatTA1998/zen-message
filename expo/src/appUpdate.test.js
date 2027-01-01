import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { UPDATE_NOTICE_MS, releaseFacts, runningLabel } from './appUpdate.js';
import {
  UPDATE_CHECK_TIMEOUT_MS, FOREGROUND_UPDATE_CHECK_MS, FAILED_UPDATE_CHECK_RETRY_MS,
  createForegroundUpdateChecker, runUpdateCheck,
} from './updateNotice.js';
import {
  MANUAL_UPDATE_TIMEOUT_MS, SELF_HEAL_TIMEOUT_MS, AUTO_RELOAD_KEY, RESTORE_KEY,
  autoReload, checkNow, createBackgroundTracker, currentPlace, pendingUpdateId, registerPlaceReader,
  claimUpdatedNotice, UPDATED_TOAST_MS, selfHeal, settingsUpdateLabel, settingsUpdateRow, shouldAutoReloadOnForeground, shouldSelfHealReload, takeRestoreSnapshot,
} from './silentUpdate.js';
import { isExternalFlowActive, withExternalFlow, clearExternalHandoff } from './externalFlow.js';
import { installedVersionLabel, nativeApplicationVersion } from './installedVersion.js';
import { loadDraft, saveDraft } from './session.js';

const expo = { version: '1.0.0', ios: { buildNumber: '13' } };
const createdAt = new Date('2026-12-10T08:54:00.000Z'); // Asia/Taipei 16:54
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const never = () => new Promise(() => {});
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: async (k) => (map.has(k) ? map.get(k) : null),
    setItem: async (k, v) => { map.set(k, String(v)); },
    removeItem: async (k) => { map.delete(k); },
  };
}

test('releaseFacts feeds the menu diagnostics; runningLabel feeds crash labels', () => {
  assert.deepEqual(releaseFacts(expo, createdAt, 'ffffffff-x', '22'), { version: '1.0.0', build: '22', when: 'Dec 10 16:54', hash: 'ffffffff' });
  assert.deepEqual(releaseFacts(expo, null, null), { version: '1.0.0', build: '13', when: null, hash: 'embedded' });
  assert.equal(runningLabel(expo, createdAt, 'ffffffff-1111-2222-3333-444444444444'), '1.0.0 (13) · Dec 10 16:54 · ffffffff');
  assert.equal(runningLabel(expo, null, null), '1.0.0 (13) · embedded');
  assert.match(read('../App.js'), /runningLabel\(/);
  assert.match(read('./BugReportSheet.js'), /releaseFacts\(expo, Updates\.createdAt, Updates\.updateId, Constants\.nativeBuildVersion\)/);
  assert.equal(UPDATE_NOTICE_MS, 5000);
});

test('no update UI in the normal flow: banners, pill and their plumbing are gone', () => {
  for (const f of ['./UpdateBanner.js', './updateBannerSpace.js']) assert.equal(existsSync(new URL(f, import.meta.url)), false, f);
  for (const f of ['../App.js', './ChatScreen.js', './Snackbar.js', './SilentUpdates.js']) {
    assert.doesNotMatch(read(f), /UpdateBanner|updateBannerSpace|useUpdateBannerHeight|reserveSpace|Checking for update|Update ready/, f);
  }
  assert.match(read('../App.js'), /<SilentUpdates \/>/);
  assert.equal(read('./SilentUpdates.js').includes('return null;'), true);
  // Android bottom inset from #482 stays.
  assert.match(read('./ChatScreen.js'), /const androidBottom = Platform\.OS === 'android' && !lifted \? insets\.bottom : 0;/);
  const config = JSON.parse(read('../app.json')).expo.updates;
  assert.equal(config.checkAutomatically, 'ON_LOAD');
  assert.equal(config.fallbackToCacheTimeout, 0);
});

test('Snackbar keeps its tap and swipe behaviour', () => {
  const snack = read('./Snackbar.js');
  assert.match(snack, /if \(barPress && Math\.abs\(dy\) < 8\) barPress\(\)/);
  assert.match(snack, /accessibilityRole=\{barPress \? 'button' : undefined\}/);
  assert.match(snack, /if \(swipeDismisses\(dy\)\) onDismiss\?\.\(\)/);
  assert.match(snack, /durationMs = UPDATE_NOTICE_MS/);
});

test('a stuck check stops waiting after five seconds and a late result still downloads', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let resolveCheck;
  const ready = [];
  let state = 'waiting';
  const result = runUpdateCheck({
    checkForUpdateAsync: () => new Promise((r) => { resolveCheck = r; }),
    fetchUpdateAsync: async () => ({ isNew: true, manifest: { id: 'next' } }),
  }, { onPending: (v) => ready.push(v) }).then((v) => { state = v; });
  await flush();
  t.mock.timers.tick(UPDATE_CHECK_TIMEOUT_MS - 1);
  await flush();
  assert.equal(state, 'waiting');
  t.mock.timers.tick(1);
  await result;
  assert.equal(state, 'timeout');
  resolveCheck({ isAvailable: true, manifest: { id: 'next' } });
  await flush();
  assert.equal(ready.length, 1);
});

test('check and download failures, including synchronous throws and missing APIs, fall through', async () => {
  const cases = [
    { checkForUpdateAsync: async () => { throw new Error('offline'); } },
    { checkForUpdateAsync: () => { throw new Error('unavailable'); } },
    { checkForUpdateAsync: async () => ({ isAvailable: true }), fetchUpdateAsync: async () => { throw new Error('download failed'); } },
    { checkForUpdateAsync: async () => ({ isAvailable: true }) },
    {},
  ];
  for (const updates of cases) assert.equal(await runUpdateCheck(updates), 'error');
  assert.equal(await runUpdateCheck({ checkForUpdateAsync: async () => ({ isAvailable: false }), fetchUpdateAsync: never }), 'none');
});

test('foreground checks download updates, throttle to one minute, and retry after failure', async () => {
  let time = 0, checks = 0, fetches = 0, fail = false;
  const check = createForegroundUpdateChecker({
    isEnabled: true,
    checkForUpdateAsync: async () => { checks++; if (fail) throw new Error('offline'); return { isAvailable: true, manifest: { id: 'NEXT' } }; },
    fetchUpdateAsync: async () => { fetches++; return { isNew: true, manifest: { id: 'NEXT' } }; },
  }, { now: () => time });
  assert.equal(await check(), 'skipped');
  time = FOREGROUND_UPDATE_CHECK_MS;
  assert.equal(await check(), 'ready');
  assert.equal(checks, 1);
  assert.equal(fetches, 1);
  time += 1;
  assert.equal(await check(), 'skipped');
  time = FOREGROUND_UPDATE_CHECK_MS * 2;
  assert.equal(await check({ pendingId: 'next' }), 'ready');
  assert.equal(fetches, 1, 'an already downloaded update is not downloaded again');
  time = FOREGROUND_UPDATE_CHECK_MS * 3;
  fail = true;
  assert.equal(await check(), 'error');
  time = FOREGROUND_UPDATE_CHECK_MS * 4;
  fail = false;
  assert.equal(await check(), 'ready');
  assert.equal(checks, 4);
});

test('foreground check timeout releases the checker for a later foreground', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let time = 0, checks = 0;
  const check = createForegroundUpdateChecker({
    isEnabled: true,
    checkForUpdateAsync: () => { checks++; return never(); },
    fetchUpdateAsync: never,
  }, { now: () => time });
  time = FOREGROUND_UPDATE_CHECK_MS;
  const first = check();
  assert.equal(await check(), 'skipped');
  t.mock.timers.tick(UPDATE_CHECK_TIMEOUT_MS);
  assert.equal(await first, 'timeout');
  time += FOREGROUND_UPDATE_CHECK_MS;
  const second = check({ isChecking: true, timedOut: true });
  t.mock.timers.tick(UPDATE_CHECK_TIMEOUT_MS);
  assert.equal(await second, 'timeout');
  assert.equal(checks, 2);
});

test('safe moment: every foreground return with a pending update, once per update id, without a minimum duration', () => {
  const ok = { returned: true, pendingId: 'B', lastAutoReloadId: null };
  assert.equal(shouldAutoReloadOnForeground(ok), true);
  assert.equal(shouldAutoReloadOnForeground({ ...ok, backgroundMs: 0 }), true);
  assert.equal(shouldAutoReloadOnForeground({ ...ok, backgroundMs: 1 }), true);
  assert.equal(shouldAutoReloadOnForeground({ ...ok, backgroundMs: 60000, platform: 'android' }), true);
  assert.equal(shouldAutoReloadOnForeground({ ...ok, externalFlowActive: true }), false, 'return from a system flow');
  assert.equal(shouldAutoReloadOnForeground({ ...ok, returned: false }), false, 'never while in the foreground');
  assert.equal(shouldAutoReloadOnForeground({ ...ok, pendingId: null }), false, 'nothing downloaded');
  assert.equal(shouldAutoReloadOnForeground({ ...ok, lastAutoReloadId: 'b' }), false, 'already auto-applied this update');
  assert.equal(shouldAutoReloadOnForeground({ ...ok, lastAutoReloadId: 'A' }), true, 'a different update may apply');
  assert.equal(shouldAutoReloadOnForeground({ ...ok, platform: 'web' }), false);
  assert.equal(shouldAutoReloadOnForeground(), false);
});

test('background tracker reports only transitions back to the foreground', () => {
  const tracker = createBackgroundTracker();
  assert.deepEqual(tracker.change('inactive'), { returned: false, externalFlowActive: false });
  assert.deepEqual(tracker.change('background'), { returned: false, externalFlowActive: false });
  assert.deepEqual(tracker.change('active'), { returned: true, externalFlowActive: false });
  assert.deepEqual(tracker.change('active'), { returned: false, externalFlowActive: false });
  tracker.change('background');
  const back = tracker.change('active');
  assert.deepEqual(back, { returned: true, externalFlowActive: false });
  assert.equal(shouldAutoReloadOnForeground({ ...back, pendingId: 'B' }), true);
});

test('external flow helper marks nested flows and clears after success, cancellation and errors', async () => {
  assert.equal(isExternalFlowActive(), false);
  const result = await withExternalFlow(() => {
    assert.equal(isExternalFlowActive(), true);
    return withExternalFlow(async () => 'inner').then((value) => {
      assert.equal(isExternalFlowActive(), true, 'outer flow is still active');
      return value;
    });
  });
  assert.equal(result, 'inner');
  assert.equal(isExternalFlowActive(), false);
  assert.deepEqual(await withExternalFlow(async () => ({ canceled: true })), { canceled: true });
  assert.equal(isExternalFlowActive(), false);
  await assert.rejects(withExternalFlow(() => { throw new Error('sync'); }), /sync/);
  assert.equal(isExternalFlowActive(), false);
  await assert.rejects(withExternalFlow(async () => { throw new Error('async'); }), /async/);
  assert.equal(isExternalFlowActive(), false);
});

test('returning from an external flow keeps the update pending until the next ordinary return', async () => {
  for (const finishBeforeReturn of [true, false]) {
    const tracker = createBackgroundTracker();
    let finish;
    const flow = withExternalFlow(() => new Promise((resolve) => { finish = resolve; }));
    tracker.change('inactive');
    tracker.change('background');
    if (finishBeforeReturn) { finish(); await flow; }
    const back = tracker.change('active');
    assert.equal(back.externalFlowActive, true);
    assert.equal(shouldAutoReloadOnForeground({ ...back, pendingId: 'B' }), false);
    if (!finishBeforeReturn) { finish(); await flow; }
    tracker.change('background');
    const next = tracker.change('active');
    assert.equal(next.externalFlowActive, false);
    assert.equal(shouldAutoReloadOnForeground({ ...next, pendingId: 'B' }), true);
  }
});

test('a viewer that resolves before the app backgrounds still exempts the following return', async () => {
  const tracker = createBackgroundTracker();
  await withExternalFlow(async () => {}, { handoff: true });
  assert.equal(isExternalFlowActive(), true);
  tracker.change('background');
  const back = tracker.change('active');
  assert.equal(shouldAutoReloadOnForeground({ ...back, pendingId: 'B' }), false);
  tracker.change('background');
  assert.equal(shouldAutoReloadOnForeground({ ...tracker.change('active'), pendingId: 'B' }), true);

  await assert.rejects(withExternalFlow(async () => { throw new Error('no viewer'); }, { handoff: true }));
  assert.equal(isExternalFlowActive(), false);
  clearExternalHandoff();
});

test('automatic reload does not start or record an update if a system flow began meanwhile', async () => {
  const storage = memoryStorage();
  let reloads = 0;
  assert.equal(await autoReload({ reloadAsync: async () => { reloads++; } }, {
    pendingId: 'B', storage, snapshot: { contactId: 'k' }, canReload: () => false,
  }), false);
  assert.equal(reloads, 0);
  assert.equal(storage.map.size, 0);
});

test('pending update id comes from the downloaded update, rollback included', () => {
  assert.equal(pendingUpdateId({ isUpdatePending: false, downloadedUpdate: { updateId: 'x' } }), null);
  assert.equal(pendingUpdateId({ isUpdatePending: true, downloadedUpdate: { updateId: 'B' } }), 'B');
  assert.equal(pendingUpdateId({ isUpdatePending: true, downloadedUpdate: { type: 'rollback' } }), 'rollback-to-embedded');
  assert.equal(pendingUpdateId(), null);
});

test('auto reload records the update id before reloading and saves the place; same id never reloads twice', async () => {
  const storage = memoryStorage();
  let reloads = 0, recordedAtReload = null;
  const updates = { reloadAsync: async () => { reloads++; recordedAtReload = storage.map.get(AUTO_RELOAD_KEY); } };
  assert.equal(await autoReload(updates, { pendingId: 'B', storage, snapshot: { contactId: 'abc', scrollOffset: 120 } }), true);
  assert.equal(reloads, 1);
  assert.equal(recordedAtReload, 'B');
  assert.equal(JSON.parse(storage.map.get(RESTORE_KEY)).contactId, 'abc');
  assert.equal(await autoReload(updates, { pendingId: 'B', storage }), false);
  assert.equal(reloads, 1);
  assert.equal(await autoReload(updates, { pendingId: 'C', storage }), true);
  assert.equal(reloads, 2);
});

test('auto reload does nothing when the once-per-id record cannot be saved, and survives reload failure', async () => {
  let reloads = 0;
  const broken = { getItem: async () => null, setItem: async () => { throw new Error('disk'); } };
  assert.equal(await autoReload({ reloadAsync: async () => { reloads++; } }, { pendingId: 'B', storage: broken }), false);
  assert.equal(reloads, 0);
  const storage = memoryStorage();
  assert.equal(await autoReload({ reloadAsync: async () => { throw new Error('busy'); } }, { pendingId: 'B', storage }), false);
});

test('self-heal: reload only into a different update than the running one, at most once per id', () => {
  assert.equal(shouldSelfHealReload({ fetchedId: 'B', runningId: 'A', lastAutoReloadId: null }), true);
  assert.equal(shouldSelfHealReload({ fetchedId: 'A', runningId: 'a', lastAutoReloadId: null }), false);
  assert.equal(shouldSelfHealReload({ fetchedId: 'B', runningId: 'A', lastAutoReloadId: 'B' }), false);
  assert.equal(shouldSelfHealReload({ fetchedId: null, runningId: 'A' }), false);
  assert.equal(shouldSelfHealReload({ fetchedId: 'B', runningId: 'A', platform: 'web' }), false);
});

test('self-heal fetches a newer update and reloads once; a repeat on the error screen does not loop', async () => {
  const storage = memoryStorage();
  let reloads = 0, fetches = 0;
  const updates = {
    isEnabled: true,
    checkForUpdateAsync: async () => ({ isAvailable: true, manifest: { id: 'FIX' } }),
    fetchUpdateAsync: async () => { fetches++; return { isNew: true, manifest: { id: 'FIX' } }; },
    reloadAsync: async () => { reloads++; },
  };
  assert.equal(await selfHeal(updates, { storage, runningId: 'BAD' }), 'reloading');
  await flush();
  assert.equal(reloads, 1);
  assert.equal(storage.map.get(AUTO_RELOAD_KEY), 'FIX');
  assert.equal(await selfHeal(updates, { storage, runningId: 'BAD' }), 'none');
  assert.equal(reloads, 1);
  assert.equal(fetches, 1);
});

test('self-heal reports none when nothing newer exists or the check fails', async () => {
  const storage = memoryStorage();
  const base = { isEnabled: true, fetchUpdateAsync: never, reloadAsync: async () => { throw new Error('no'); } };
  assert.equal(await selfHeal({ ...base, checkForUpdateAsync: async () => ({ isAvailable: false }) }, { storage, runningId: 'A' }), 'none');
  assert.equal(await selfHeal({ ...base, checkForUpdateAsync: async () => { throw new Error('offline'); } }, { storage, runningId: 'A' }), 'error');
  assert.equal(await selfHeal({ ...base, checkForUpdateAsync: async () => ({ isAvailable: true, manifest: { id: 'A' } }) }, { storage, runningId: 'A' }), 'none');
  assert.equal(await selfHeal({ isEnabled: false }, { storage }), 'none');
  assert.equal(await selfHeal(base, { storage, platform: 'web' }), 'none');
});

test('self-heal gives up after 15 seconds and does not reload late', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(SELF_HEAL_TIMEOUT_MS, 15000);
  let reloads = 0, finishFetch;
  const updates = {
    isEnabled: true,
    checkForUpdateAsync: async () => ({ isAvailable: true, manifest: { id: 'FIX' } }),
    fetchUpdateAsync: () => new Promise((r) => { finishFetch = r; }),
    reloadAsync: async () => { reloads++; },
  };
  const result = selfHeal(updates, { storage: memoryStorage(), runningId: 'BAD' });
  await flush();
  t.mock.timers.tick(SELF_HEAL_TIMEOUT_MS);
  assert.equal(await result, 'timeout');
  finishFetch({ isNew: true, manifest: { id: 'FIX' } });
  await flush();
  assert.equal(reloads, 0);
});

test('restore snapshot round-trips the open chat, panel and scroll offset, once, and ignores stale entries', async () => {
  const storage = memoryStorage();
  const stop = registerPlaceReader(() => ({ contactId: 'k7', panel: 'chat', scrollOffset: 240 }));
  const place = currentPlace();
  stop();
  assert.equal(currentPlace(), null);
  await autoReload({ reloadAsync: async () => {} }, { pendingId: 'B', storage, snapshot: place });
  const snap = await takeRestoreSnapshot(storage);
  assert.equal(snap.contactId, 'k7');
  assert.equal(snap.panel, 'chat');
  assert.equal(snap.scrollOffset, 240);
  assert.equal(await takeRestoreSnapshot(storage), null, 'consumed once');
  storage.map.set(RESTORE_KEY, JSON.stringify({ contactId: 'k7', at: 0 }));
  assert.equal(await takeRestoreSnapshot(storage, { now: () => 10 * 60 * 1000 }), null, 'stale');
  storage.map.set(RESTORE_KEY, '{bad');
  assert.equal(await takeRestoreSnapshot(storage), null);
  const screen = read('./ChatScreen.js');
  assert.match(screen, /takeRestoreSnapshot\(AsyncStorage\)/);
  assert.match(screen, /registerPlaceReader\(/);
});

test('composer drafts already persist per chat, so a reload keeps them', async () => {
  assert.match(read('./ComposerFooter.js'), /saveDraft\(v, persistDraft\)/);
  assert.match(read('./ChatScreen.js'), /persistDraft=\{"c\." \+ selectedContactId\}/);
  assert.match(read('./ComposerFooter.js'), /loadDraft\(persistDraft\)/);
  assert.equal(typeof loadDraft, 'function');
  assert.equal(typeof saveDraft, 'function');
});

test('settings row label and Check now states', async () => {
  assert.equal(settingsUpdateLabel('1.0.5', '2b8f7a19-0000-1111-2222-333333333333'), 'Up to date · 1.0.5 (2b8f7a19)');
  assert.equal(settingsUpdateLabel('1.0.5', null), 'Up to date · 1.0.5 (embedded)');
  const row = read('./UpdateStatusRow.js');
  assert.match(row, /Check now/);
  assert.match(read('./ChatSettings.js'), /<UpdateStatusRow /);

  const states = [];
  let reloads = 0;
  const updates = {
    isEnabled: true,
    checkForUpdateAsync: async () => ({ isAvailable: true, manifest: { id: 'B' } }),
    fetchUpdateAsync: async () => ({ isNew: true, manifest: { id: 'B' } }),
    reloadAsync: async () => { reloads++; },
  };
  assert.equal(await checkNow(updates, { report: (s) => states.push(s.text) }), 'reloading');
  assert.deepEqual(states, ['Checking…', 'Downloading…', 'Updating…']);
  assert.equal(reloads, 1);

  const none = [];
  assert.equal(await checkNow({ ...updates, checkForUpdateAsync: async () => ({ isAvailable: false }) }, { report: (s) => none.push(s.text) }), 'none');
  assert.deepEqual(none, ['Checking…', 'Up to date']);

  const failed = [];
  assert.equal(await checkNow({ ...updates, checkForUpdateAsync: async () => { throw new Error('offline'); } }, { report: (s) => failed.push(s.text) }), 'error');
  assert.equal(failed.at(-1), "Couldn't check, try again later");

  const web = [];
  assert.equal(await checkNow(updates, { platform: 'web', report: (s) => web.push(s.text) }), 'none');
  assert.deepEqual(web, ['Up to date']);
});

test('Check now times out after 15 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(MANUAL_UPDATE_TIMEOUT_MS, 15000);
  const states = [];
  const result = checkNow({ isEnabled: true, checkForUpdateAsync: never, fetchUpdateAsync: never, reloadAsync: never }, { report: (s) => states.push(s.text) });
  await flush();
  t.mock.timers.tick(MANUAL_UPDATE_TIMEOUT_MS);
  assert.equal(await result, 'timeout');
  assert.deepEqual(states, ['Checking…', "Couldn't check, try again later"]);
});

test('error screen keeps Retry, Log out and Details, and shows the self-heal line', () => {
  const boot = read('./boot.js');
  assert.match(boot, /accessibilityLabel="Retry"/);
  assert.match(boot, /accessibilityLabel="Log out"/);
  assert.match(boot, /safe-stack-toggle/);
  assert.match(boot, /Looking for a fix…/);
  assert.match(boot, /No fix yet/);
  assert.match(boot, /selfHeal\(Updates/);
});

test('settings row offers Restart now only when a downloaded update is waiting', () => {
  const base = { version: '1.0.5', updateId: '2b8f7a19-0000-1111-2222-333333333333', platform: 'ios' };
  const idle = { ready: false, text: 'Up to date · 1.0.5 (2b8f7a19)', action: 'Check now' };
  assert.deepEqual(settingsUpdateRow({ ...base, updates: { isUpdatePending: false } }), idle);
  const ready = { ready: true, text: 'Update ready', action: 'Restart now' };
  const pending = { isUpdatePending: true, downloadedUpdate: { updateId: 'B' } };
  assert.deepEqual(settingsUpdateRow({ ...base, updates: pending }), ready);
  assert.deepEqual(settingsUpdateRow({ ...base, platform: 'android', updates: pending, status: { phase: 'done', text: 'Up to date' } }), ready);
  assert.deepEqual(settingsUpdateRow({ ...base, updates: { isUpdatePending: true, downloadedUpdate: { type: 'rollback' } } }), ready);
  assert.deepEqual(settingsUpdateRow({ ...base, updates: { downloadProgress: 0.5 }, status: { phase: 'downloading', text: 'Downloading…' } }),
    { ready: false, text: 'Downloading… 50%', action: 'Check now' });
  assert.deepEqual(settingsUpdateRow({ ...base, updates: {}, status: { phase: 'checking', text: 'Checking…' } }),
    { ready: false, text: 'Checking…', action: 'Check now' });
  assert.deepEqual(settingsUpdateRow({ ...base, platform: 'web', updates: pending }), idle);
  assert.deepEqual(settingsUpdateRow({ ...base, updates: pending, status: { phase: 'restart-failed', text: "Couldn't restart, try again" } }),
    { ready: true, text: "Couldn't restart, try again", action: 'Restart now' });
});

test('manual Restart now saves the current chat before reloading, even if an automatic reload was already recorded', async () => {
  const storage = memoryStorage({ [AUTO_RELOAD_KEY]: 'B' });
  let savedAtReload = null;
  const updates = { reloadAsync: async () => { savedAtReload = JSON.parse(storage.map.get(RESTORE_KEY)); } };
  assert.equal(await autoReload(updates, { pendingId: 'B', storage, snapshot: { contactId: 'k7', panel: 'chat', scrollOffset: 12 }, manual: true }), true);
  assert.equal(savedAtReload.contactId, 'k7');
  assert.equal(savedAtReload.panel, 'chat');
  assert.equal(savedAtReload.scrollOffset, 12);
  assert.equal(storage.map.get(AUTO_RELOAD_KEY), 'B');
});

test('downloaded background updates and embedded builds are visible in the settings row', () => {
  const base = { version: '1.0.5', updateId: 'abc', embedded: true, platform: 'ios' };
  assert.deepEqual(settingsUpdateRow({ ...base, updates: { isDownloading: true, downloadProgress: 0.25 } }),
    { ready: false, text: 'Downloading… 25%', action: 'Check now' });
  assert.equal(settingsUpdateRow({ ...base, updates: {} }).text, 'Up to date · 1.0.5 (built-in)');
  assert.equal(settingsUpdateRow({ ...base, updates: { isUpdatePending: true, downloadedUpdate: { updateId: 'next' } } }).text, 'Update ready');
});

test('rejected automatic reload can retry, while a successful one remains recorded', async () => {
  const storage = memoryStorage({ [AUTO_RELOAD_KEY]: 'previous' });
  assert.equal(await autoReload({ reloadAsync: async () => { throw new Error('busy'); } }, { pendingId: 'B', storage }), false);
  assert.equal(storage.map.get(AUTO_RELOAD_KEY), 'previous');
  let reloads = 0;
  const updates = { reloadAsync: async () => { reloads++; } };
  assert.equal(await autoReload(updates, { pendingId: 'B', storage }), true);
  assert.equal(await autoReload(updates, { pendingId: 'B', storage }), false);
  assert.equal(reloads, 1);
});

test('failed foreground check can retry sooner than a successful check', async () => {
  let time = 0, fail = true, checks = 0;
  const check = createForegroundUpdateChecker({
    isEnabled: true,
    checkForUpdateAsync: async () => { checks++; if (fail) throw new Error('offline'); return { isAvailable: false }; },
    fetchUpdateAsync: async () => ({ isNew: false }),
  }, { now: () => time });
  time = FOREGROUND_UPDATE_CHECK_MS;
  assert.equal(await check(), 'error');
  time += FAILED_UPDATE_CHECK_RETRY_MS;
  fail = false;
  assert.equal(await check(), 'none');
  time += FAILED_UPDATE_CHECK_RETRY_MS;
  assert.equal(await check(), 'skipped');
  assert.equal(checks, 2);
});

test('installed version shows native version and build, running update and Taipei time, or built-in', () => {
  const constants = { expoConfig: { version: '1.0.2', ios: { buildNumber: '1' } }, platform: { ios: { buildNumber: '27' } } };
  const createdAt = new Date('2027-01-01T06:30:00Z');
  const updates = { updateId: '52d86349-0000', createdAt, isEmbeddedLaunch: false };
  assert.equal(installedVersionLabel({ constants, native: { version: '1.0.5', build: '28' }, updates, platform: 'ios' }),
    '1.0.5 (28) · update 52d8634 · Jan 1 2:30 PM');
  assert.equal(installedVersionLabel({ constants, updates: { ...updates, isEmbeddedLaunch: true }, platform: 'ios' }),
    '1.0.2 (27) · built-in');
  assert.equal(installedVersionLabel({ constants, native: { version: '1.0.4', build: '6' }, updates, platform: 'android' }),
    '1.0.4 (6) · update 52d8634 · Jan 1 2:30 PM');

  assert.deepEqual(nativeApplicationVersion('ios', { requireOptionalNativeModule: (name) => {
    assert.equal(name, 'ExpoApplication');
    return { nativeApplicationVersion: '1.0.2', nativeBuildVersion: '25' };
  } }), { version: '1.0.2', build: '25' });
  assert.deepEqual(nativeApplicationVersion('ios', { requireOptionalNativeModule: () => null }), {});
  assert.deepEqual(nativeApplicationVersion('web', { requireOptionalNativeModule: () => { throw new Error('web'); } }), {});
  assert.match(read('./UpdateStatusRow.js'), /testID="installed-version"/);
});

test('updated toast is claimed once per applied update and not for a fresh embedded install', async () => {
  const storage = memoryStorage();
  const embedded = { isEnabled: true, isEmbeddedLaunch: true, updateId: 'embedded' };
  const update = { isEnabled: true, isEmbeddedLaunch: false, updateId: '52d86349-0000' };
  assert.equal(await claimUpdatedNotice(embedded, storage, 'ios'), null);
  assert.equal(await claimUpdatedNotice(update, storage, 'ios'), 'Updated');
  assert.equal(await claimUpdatedNotice(update, storage, 'ios'), null);
  assert.equal(await claimUpdatedNotice({ ...update, updateId: '87d628b5-0000' }, storage, 'android'), 'Updated');
  assert.equal(await claimUpdatedNotice(embedded, storage, 'ios'), 'Updated');
  assert.equal(await claimUpdatedNotice(update, memoryStorage(), 'web'), null);
  assert.equal(UPDATED_TOAST_MS, 2000);
});

test('updated snackbar shows the published description or just Updated', async () => {
  const update = { isEnabled: true, isEmbeddedLaunch: false, updateId: '52d86349-0000' };
  const titled = { ...update, manifest: { extra: { expoClient: { extra: { updateTitle: '  Update notice shows what changed  ' } } } } };
  assert.equal(await claimUpdatedNotice(titled, memoryStorage(), 'ios'), 'Updated · Update notice shows what changed');
  assert.equal(await claimUpdatedNotice(update, memoryStorage(), 'android', 'Adds device update status'), 'Updated · Adds device update status');
  const untitled = { ...update, manifest: { extra: { expoClient: { extra: { updateTitle: '   ' } } } } };
  assert.equal(await claimUpdatedNotice(untitled, memoryStorage(), 'ios'), 'Updated');
  assert.equal(await claimUpdatedNotice(update, memoryStorage(), 'android'), 'Updated');
  assert.equal(await claimUpdatedNotice({ ...update, isEmbeddedLaunch: true }, {
    getItem: async () => 'previous', setItem: async () => {},
  }, 'ios'), 'Updated');
});
