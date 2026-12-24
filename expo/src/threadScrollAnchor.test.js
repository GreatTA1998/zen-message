import test from 'node:test';
import assert from 'node:assert/strict';
import { beginAnchor, cancelAnchor, createAnchorState, nextAnchoredOffset, noteCellLayout, noteContentSize, resolveAnchor } from './threadScrollAnchor.js';

test('expanding scrolls down in inverted coordinates by the height delta; collapsing scrolls back', () => {
  assert.equal(nextAnchoredOffset(40, 100, 260), 200);
  assert.equal(nextAnchoredOffset(200, 260, 100), 40);
});

test('never scrolls past the bottom and ignores missing or unchanged heights', () => {
  assert.equal(nextAnchoredOffset(30, 300, 100), 0);
  assert.equal(nextAnchoredOffset(0, 300, 100), null);
  assert.equal(nextAnchoredOffset(10, null, 100), null);
  assert.equal(nextAnchoredOffset(10, 100, 100), null);
});

test('waits for the content size to update before scrolling, then applies once', () => {
  const s = createAnchorState(), heights = new Map([['r', 120]]);
  noteContentSize(s, 900);
  beginAnchor(s, 'r');
  noteCellLayout(s, 'r', 300, heights);
  assert.equal(resolveAnchor(s, 0), null); // content size not updated yet: would be clamped on iOS at offset 0
  noteContentSize(s, 1080);
  assert.equal(resolveAnchor(s, 0), 180);
  assert.equal(resolveAnchor(s, 180), null);
});

test('content size arriving before the cell layout still applies on layout; other cells are ignored', () => {
  const s = createAnchorState(), heights = new Map([['r', 300], ['x', 50]]);
  noteContentSize(s, 1080);
  beginAnchor(s, 'r');
  noteContentSize(s, 900);
  noteCellLayout(s, 'x', 70, heights);
  assert.equal(resolveAnchor(s, 180), null);
  noteCellLayout(s, 'r', 120, heights);
  assert.equal(resolveAnchor(s, 180), 0);
});

test('fallback timer applies when content size never changes; manual scroll cancels', () => {
  const s = createAnchorState(), heights = new Map([['r', 100]]);
  noteContentSize(s, 800);
  beginAnchor(s, 'r');
  noteCellLayout(s, 'r', 150, heights);
  assert.equal(resolveAnchor(s, 0), null);
  assert.equal(resolveAnchor(s, 0, true), 50);
  beginAnchor(s, 'r');
  cancelAnchor(s);
  noteCellLayout(s, 'r', 100, heights);
  assert.equal(resolveAnchor(s, 50, true), null);
});
