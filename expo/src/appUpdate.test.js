import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { noticeForLaunch, UPDATE_NOTICE } from './appUpdate.js';

test('the update snackbar is shown once for a new OTA, never for the embedded binary', () => {
  assert.equal(noticeForLaunch({ updateId: 'aaa', isEmbeddedLaunch: false, lastShownId: null }), UPDATE_NOTICE);
  assert.equal(noticeForLaunch({ updateId: 'aaa', isEmbeddedLaunch: false, lastShownId: 'bbb' }), UPDATE_NOTICE);
  assert.equal(noticeForLaunch({ updateId: 'aaa', isEmbeddedLaunch: false, lastShownId: 'aaa' }), null);
  assert.equal(noticeForLaunch({ updateId: 'aaa', isEmbeddedLaunch: true, lastShownId: null }), null);
  assert.equal(noticeForLaunch({ updateId: null, isEmbeddedLaunch: false, lastShownId: null }), null);
});

test('JS never checks, fetches, or reloads updates itself (launch crash, expo/expo#47315)', () => {
  for (const p of ['../App.js', './boot.js', './bootPhase.js']) {
    assert.doesNotMatch(readFileSync(new URL(p, import.meta.url), 'utf8'), /reloadAsync|fetchUpdateAsync|checkForUpdateAsync|applyReadyUpdate/);
  }
});
