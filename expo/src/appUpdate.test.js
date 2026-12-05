import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { noticeForLaunch, snackbarBottom, swipeDismisses, UPDATE_NOTICE, UPDATE_NOTICE_MS } from './appUpdate.js';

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

test('snackbar auto-closes after exactly 5 seconds and supports manual dismiss', () => {
  assert.equal(UPDATE_NOTICE_MS, 5000);
  assert.equal(swipeDismisses(47), false);
  assert.equal(swipeDismisses(48), true);
  assert.equal(snackbarBottom(0), 96);
  assert.equal(snackbarBottom(300), 396);
  const src = readFileSync(new URL('./Snackbar.js', import.meta.url), 'utf8');
  assert.match(src, /setTimeout\(onDismiss,\s*durationMs\)/);
  assert.match(src, /testID=\{`\$\{testID\}-close`\}/);
  assert.match(src, /swipeDismisses\(/);
});
