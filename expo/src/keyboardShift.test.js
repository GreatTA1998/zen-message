import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keyboardShift, spaceBelow } from './keyboardShift.js';
import { KEYBOARD_SHIFT_TIMING } from './keyboardTiming.js';

test('no thread: the main chat lifts by the full keyboard inset', () => {
  assert.equal(keyboardShift(300, false, 500), 300);
  assert.equal(keyboardShift(300, false, null), 300);
});

test('thread with ample room below: nothing moves', () => {
  assert.equal(keyboardShift(300, true, 300), 0);
  assert.equal(keyboardShift(300, true, 520), 0);
});

test('thread partially overlapped: lifts by exactly the overlap', () => {
  assert.equal(keyboardShift(300, true, 155), 145);
  assert.equal(keyboardShift(300, true, 276), 24);
});

test('thread at or past the bottom: lifts by the full inset', () => {
  assert.equal(keyboardShift(300, true, 0), 300);
  assert.equal(keyboardShift(300, true, -80), 300);
});

test('keyboard closed: no lift', () => {
  assert.equal(keyboardShift(0, true, 40), 0);
  assert.equal(keyboardShift(0, false, null), 0);
});

test('thread open but not measured yet: falls back to the full inset', () => {
  assert.equal(keyboardShift(300, true, null), 300);
});

test('room below = cell layout y minus scroll offset (inverted list)', () => {
  assert.equal(spaceBelow(155, 0), 155);
  assert.equal(spaceBelow(609, 331), 278);
  assert.equal(spaceBelow(155, 200), -45);
  assert.equal(spaceBelow(undefined, 0), null);
});

test('keyboard shift and thread-open motion run at 125ms, and iOS keyboard events do not override it with their own duration', () => {
  assert.equal(KEYBOARD_SHIFT_TIMING.duration, 125);
  const inset = readFileSync(new URL('./useKeyboardInset.js', import.meta.url), 'utf8');
  assert.doesNotMatch(inset, /e\?\.duration/);
  const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
  assert.match(chat, /withTiming\(hideChrome \? 1 : 0, KEYBOARD_SHIFT_TIMING\)/);
  assert.match(chat, /paddingBottom: kbShift\.value/);
  assert.match(chat, /keyboardShift\(keyboardInset, replyStack\.length > 0, threadAnchor\.room\)/);
});
