import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  COPY, UPDATE_EXPLAIN, UPDATE_NOTICE_MS,
  appIdentity, bannerFromNative, shortUpdateId, snackbarBottom, swipeDismisses,
} from './appUpdate.js';

const base = {
  updateId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  isEmbeddedLaunch: false,
  lastSeenId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  isChecking: false, isDownloading: false, isUpdatePending: false,
};
const FORBIDDEN = /\b(reloadAsync|fetchUpdateAsync|checkForUpdateAsync|applyReadyUpdate)\s*\(/;
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('idle: nothing new → no banner', () => {
  assert.deepEqual(bannerFromNative(base), { kind: 'idle', text: null, persistent: false, showSpinner: false });
});

test('checking: spinner + Checking for update…', () => {
  const b = bannerFromNative({ ...base, isChecking: true });
  assert.equal(b.kind, 'checking');
  assert.equal(b.text, 'Checking for update…');
  assert.equal(b.persistent && b.showSpinner, true);
});

test('downloading: spinner + Downloading update…', () => {
  const b = bannerFromNative({ ...base, isDownloading: true });
  assert.equal(b.kind, 'downloading');
  assert.equal(b.text, COPY.downloading);
  assert.equal(b.text, 'Downloading update…');
  assert.equal(b.persistent && b.showSpinner, true);
});

test('pending: persistent Close and reopen wording, no spinner', () => {
  const b = bannerFromNative({ ...base, isUpdatePending: true });
  assert.equal(b.kind, 'pending');
  assert.equal(b.text, 'Update downloaded. Close and reopen the app to apply it.');
  assert.equal(b.persistent, true);
  assert.equal(b.showSpinner, false);
});

test('applied: auto-close after relaunch on newer update', () => {
  const b = bannerFromNative({ ...base, updateId: 'ffffffff-1111-2222-3333-444444444444', lastSeenId: 'old' });
  assert.equal(b.kind, 'applied');
  assert.equal(b.text, "Updated. You're on the latest version.");
  assert.equal(b.persistent || b.showSpinner, false);
});

test('priority: applied > pending > downloading > checking', () => {
  assert.equal(bannerFromNative({ ...base, updateId: 'new', lastSeenId: 'old', isUpdatePending: true, isDownloading: true, isChecking: true }).kind, 'applied');
  assert.equal(bannerFromNative({ ...base, isUpdatePending: true, isDownloading: true, isChecking: true }).kind, 'pending');
  assert.equal(bannerFromNative({ ...base, isDownloading: true, isChecking: true }).kind, 'downloading');
});

test('embedded / null updateId never show applied', () => {
  assert.equal(bannerFromNative({ ...base, isEmbeddedLaunch: true, lastSeenId: null, updateId: 'aaa' }).kind, 'idle');
  assert.equal(bannerFromNative({ ...base, updateId: null, lastSeenId: null }).kind, 'idle');
});

test('app identity line: version, build, short update id + explain', () => {
  const id = appIdentity({ version: '1.0.0', buildNumber: '1', updateId: '40191bf8-0b82-4591-975c-92e7dbe4a579' });
  assert.equal(id.line, 'Version 1.0.0 · build 1 · update 40191bf8');
  assert.equal(id.explain, UPDATE_EXPLAIN);
  assert.equal(shortUpdateId(null), 'embedded');
  assert.match(UPDATE_EXPLAIN, /close and reopen/i);
});

test('JS never calls forbidden update APIs (expo/expo#47315)', () => {
  for (const p of ['../App.js', './boot.js', './bootPhase.js', './UpdateBanner.js', './appUpdate.js', './ChatSettings.js', './Snackbar.js']) {
    assert.doesNotMatch(read(p), FORBIDDEN);
  }
});

test('UpdateBanner observes useUpdates only', () => {
  const src = read('./UpdateBanner.js');
  assert.match(src, /Updates\.useUpdates\(/);
  assert.match(src, /bannerFromNative\(/);
  assert.doesNotMatch(src, FORBIDDEN);
});

test('applied auto-closes in 5s; pending/downloading stay; snackbar supports spinner + null duration', () => {
  assert.equal(UPDATE_NOTICE_MS, 5000);
  assert.equal(bannerFromNative({ ...base, updateId: 'new', lastSeenId: 'old' }).persistent, false);
  assert.equal(bannerFromNative({ ...base, isUpdatePending: true }).persistent, true);
  assert.equal(swipeDismisses(47), false);
  assert.equal(swipeDismisses(48), true);
  assert.equal(snackbarBottom(300), 396);
  const src = read('./Snackbar.js');
  assert.match(src, /durationMs == null/);
  assert.match(src, /setTimeout\(onDismiss,\s*durationMs\)/);
  assert.match(src, /ActivityIndicator/);
  assert.match(src, /testID=\{`\$\{testID\}-close`\}/);
});
