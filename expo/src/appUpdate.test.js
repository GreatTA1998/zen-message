import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { UPDATE_EXPLAIN, UPDATE_NOTICE_MS, bannerFromNative, runningLabel } from './appUpdate.js';

const expo = { version: '1.0.0', ios: { buildNumber: '13' } };
const createdAt = new Date('2026-12-10T08:54:00.000Z'); // Asia/Taipei 16:54
const label = runningLabel(expo, createdAt, 'ffffffff-1111-2222-3333-444444444444');
const base = {
  updateId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', isEmbeddedLaunch: false,
  lastSeenId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', label,
  isChecking: false, isDownloading: false, isUpdatePending: false,
};
const FORBIDDEN = /\b(reloadAsync|fetchUpdateAsync|checkForUpdateAsync|applyReadyUpdate)\s*\(/;
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('runningLabel matches banner/menu id', () => {
  assert.equal(label, '1.0.0 (13) · Dec 10 16:54 · ffffffff');
  assert.equal(runningLabel(expo, null, null), '1.0.0 (13) · embedded');
  assert.equal(runningLabel({ version: '1.0.0', android: { versionCode: 7 } }, createdAt, '40191bf8-x'), '1.0.0 (7) · Dec 10 16:54 · 40191bf8');
  assert.equal(runningLabel(expo, createdAt, 'ffffffff-x', '13'), '1.0.0 (13) · Dec 10 16:54 · ffffffff');
  assert.match(read('../App.js'), /withDiag\(/);
  assert.match(read('../App.js'), /runningLabel\(/);
});

test('banner kinds: idle/checking/downloading/pending/applied priority; embedded skip', () => {
  assert.equal(bannerFromNative(base), null);
  assert.equal(bannerFromNative({ ...base, isChecking: true }).kind, 'checking');
  assert.equal(bannerFromNative({ ...base, isDownloading: true }).kind, 'downloading');
  assert.equal(bannerFromNative({ ...base, isUpdatePending: true }).kind, 'pending');
  const b = bannerFromNative({ ...base, updateId: 'ffffffff-1111-2222-3333-444444444444', lastSeenId: 'old' });
  assert.deepEqual(b, { kind: 'applied', text: `Updated to ${label}.`, ms: UPDATE_NOTICE_MS, spin: false });
  assert.equal(bannerFromNative({ ...base, updateId: 'new', lastSeenId: 'old', isUpdatePending: true, isDownloading: true, isChecking: true }).kind, 'applied');
  assert.equal(bannerFromNative({ ...base, isUpdatePending: true, isDownloading: true, isChecking: true }).kind, 'pending');
  assert.equal(bannerFromNative({ ...base, isDownloading: true, isChecking: true }).kind, 'downloading');
  assert.equal(bannerFromNative({ ...base, isEmbeddedLaunch: true, lastSeenId: null, updateId: 'aaa' }), null);
  assert.equal(bannerFromNative({ ...base, updateId: null, lastSeenId: null }), null);
});

test('no forbidden update APIs; UpdateBanner + menu share runningLabel', () => {
  assert.match(UPDATE_EXPLAIN, /force-quit/i);
  for (const p of ['../App.js', './boot.js', './bootPhase.js', './UpdateBanner.js', './appUpdate.js', './ChatSettings.js', './Snackbar.js']) {
    assert.doesNotMatch(read(p), FORBIDDEN);
  }
  assert.match(read('./UpdateBanner.js'), /Updates\.useUpdates\(/);
  assert.match(read('./UpdateBanner.js'), /runningLabel\(/);
  assert.match(read('./ChatSettings.js'), /runningLabel\(/);
  assert.doesNotMatch(read('./UpdateBanner.js'), /stickyApplied|setUpdateNotice|noticeForLaunch/);
  assert.doesNotMatch(read('../App.js'), /noticeForLaunch|updateNotice|APPLIED_UPDATE_KEY/);
  assert.doesNotMatch(read('./appUpdate.js'), /You're on the|on the lat/);
});
