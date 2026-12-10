import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { UPDATE_EXPLAIN, UPDATE_NOTICE_MS, appBuildLine, bannerFromNative, snackbarBottom, swipeDismisses } from './appUpdate.js';

const base = {
  updateId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  isEmbeddedLaunch: false,
  lastSeenId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  isChecking: false, isDownloading: false, isUpdatePending: false,
};
const FORBIDDEN = /\b(reloadAsync|fetchUpdateAsync|checkForUpdateAsync|applyReadyUpdate)\s*\(/;
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('idle → null', () => assert.equal(bannerFromNative(base), null));

test('checking', () => {
  const b = bannerFromNative({ ...base, isChecking: true });
  assert.equal(b.kind, 'checking');
  assert.equal(b.text, 'Checking for update…');
  assert.equal(b.spin && b.ms === null, true);
});

test('downloading', () => {
  const b = bannerFromNative({ ...base, isDownloading: true });
  assert.equal(b.kind, 'downloading');
  assert.equal(b.text, 'Downloading update…');
  assert.equal(b.spin && b.ms === null, true);
});

test('pending', () => {
  const b = bannerFromNative({ ...base, isUpdatePending: true });
  assert.equal(b.kind, 'pending');
  assert.equal(b.text, 'Update downloaded. Close and reopen the app to apply it.');
  assert.equal(b.spin || b.ms != null, false);
});

test('applied', () => {
  const b = bannerFromNative({ ...base, updateId: 'ffffffff-1111-2222-3333-444444444444', lastSeenId: 'old' });
  assert.equal(b.kind, 'applied');
  assert.equal(b.text, "Updated. You're on the latest version.");
  assert.equal(b.ms, UPDATE_NOTICE_MS);
  assert.equal(b.spin, false);
});

test('priority applied > pending > downloading > checking', () => {
  assert.equal(bannerFromNative({ ...base, updateId: 'new', lastSeenId: 'old', isUpdatePending: true, isDownloading: true, isChecking: true }).kind, 'applied');
  assert.equal(bannerFromNative({ ...base, isUpdatePending: true, isDownloading: true, isChecking: true }).kind, 'pending');
  assert.equal(bannerFromNative({ ...base, isDownloading: true, isChecking: true }).kind, 'downloading');
});

test('embedded / null updateId never applied', () => {
  assert.equal(bannerFromNative({ ...base, isEmbeddedLaunch: true, lastSeenId: null, updateId: 'aaa' }), null);
  assert.equal(bannerFromNative({ ...base, updateId: null, lastSeenId: null }), null);
});

test('app build line + explain', () => {
  assert.equal(appBuildLine('1.0.0', '1', '40191bf8-0b82-4591-975c-92e7dbe4a579'), 'Version 1.0.0 · build 1 · update 40191bf8');
  assert.equal(appBuildLine('1.0.0', '1', null), 'Version 1.0.0 · build 1 · update embedded');
  assert.match(UPDATE_EXPLAIN, /close and reopen/i);
});

test('no forbidden update API calls; banner is pure fn + UpdateBanner observer', () => {
  for (const p of ['../App.js', './boot.js', './bootPhase.js', './UpdateBanner.js', './appUpdate.js', './ChatSettings.js', './Snackbar.js']) {
    assert.doesNotMatch(read(p), FORBIDDEN);
  }
  assert.match(read('./UpdateBanner.js'), /Updates\.useUpdates\(/);
  assert.doesNotMatch(read('./UpdateBanner.js'), /stickyApplied|setUpdateNotice|noticeForLaunch/);
  assert.doesNotMatch(read('../App.js'), /noticeForLaunch|updateNotice|APPLIED_UPDATE_KEY/);
});

test('snackbar: 5s applied, null duration skips timer, spinner + dismiss', () => {
  assert.equal(UPDATE_NOTICE_MS, 5000);
  assert.equal(swipeDismisses(47), false);
  assert.equal(swipeDismisses(48), true);
  assert.equal(snackbarBottom(300), 396);
  const src = read('./Snackbar.js');
  assert.match(src, /durationMs == null/);
  assert.match(src, /setTimeout\(onDismiss,\s*durationMs\)/);
  assert.match(src, /ActivityIndicator/);
});
