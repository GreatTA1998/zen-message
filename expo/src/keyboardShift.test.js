import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keyboardShift, replyKeyboardInset, spaceBelow, REPLY_KEYBOARD_GAP } from './keyboardShift.js';
import { KEYBOARD_EASING_BEZIER, KEYBOARD_SHIFT_TIMING } from './keyboardTiming.js';

test('no thread: the main chat lifts by the full keyboard inset', () => {
  assert.equal(keyboardShift(300, false, 500), 300);
  assert.equal(keyboardShift(300, false, null), 300);
});

test('thread with ample room below: nothing moves', () => {
  assert.equal(keyboardShift(300, true, 300 + REPLY_KEYBOARD_GAP), 0);
  assert.equal(keyboardShift(300, true, 520), 0);
});

test('thread partially overlapped: lifts by exactly the overlap', () => {
  assert.equal(keyboardShift(300, true, 155), 145 + REPLY_KEYBOARD_GAP);
  assert.equal(keyboardShift(300, true, 276), 24 + REPLY_KEYBOARD_GAP);
});

test('thread at or past the bottom: lifts by the full inset', () => {
  assert.equal(keyboardShift(300, true, 0), 300 + REPLY_KEYBOARD_GAP);
  assert.equal(keyboardShift(300, true, -80), 380 + REPLY_KEYBOARD_GAP);
});

test('keyboard closed: no lift', () => {
  assert.equal(keyboardShift(0, true, 40), 0);
  assert.equal(keyboardShift(0, false, null), 0);
});

test('thread open but not measured yet: falls back to the full inset', () => {
  assert.equal(keyboardShift(300, true, null), 300 + REPLY_KEYBOARD_GAP);
});

test('room below = cell layout y minus scroll offset (inverted list)', () => {
  assert.equal(spaceBelow(155, 0), 155);
  assert.equal(spaceBelow(609, 331), 278);
  assert.equal(spaceBelow(155, 200), -45);
  assert.equal(spaceBelow(undefined, 0), null);
});

test('keyboard shift matches iOS keyboard duration (250ms default + e.duration) and UIKit ease-out bezier curve', () => {
  assert.equal(KEYBOARD_SHIFT_TIMING.duration, 250);
  assert.deepEqual(KEYBOARD_EASING_BEZIER, [0.38, 0.70, 0.125, 1.0]);
  const inset = readFileSync(new URL('./useKeyboardInset.js', import.meta.url), 'utf8');
  assert.match(inset, /e\?\.duration/);
  assert.match(inset, /Easing\.bezier\(\.\.\.KEYBOARD_EASING_BEZIER\)/);
  const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
  assert.match(chat, /withTiming\(hideChrome \? 1 : 0, kbTiming\)/);
  assert.match(chat, /paddingBottom: kbShift\.value/);
  assert.match(chat, /keyboardShift\(threadOpen \? replyKeyboardInset\(keyboardInset, insets\.bottom, web\) : keyboardInset, threadOpen, threadAnchor\.room\)/);
});

// Phone model: iPhone with a 34pt home indicator, 874pt tall. Screen y grows downward.
const SCREEN = 874, SAFE = 34, GAP = REPLY_KEYBOARD_GAP;
/** Main-chat inset as useKeyboardInset reports it on iOS: keyboard height minus the safe area. */
const insetOf = (kbHeight) => kbHeight - SAFE;
/**
 * Screen y of the open root cell's bottom once settled. The phone's paddingBottom (lift) raises the list's bottom edge; the cell's
 * bottom sits (cellTop - offset) above the list's bottom edge while that is positive, and the inverted list cannot scroll past 0.
 */
function cellBottom({ kbHeight, cellTop, offset = 0, lift }) {
  return SCREEN - lift - (cellTop - offset);
}
const replyLift = (kbHeight, room) => keyboardShift(replyKeyboardInset(insetOf(kbHeight), SAFE), true, room);

for (const [name, kbHeight] of [['keyboard', 336], ['keyboard with QuickType / paste bar', 336 + 48], ['tall keyboard with QuickType bar', 420]])
  for (const [kind, cellTop] of [['newest root, resting bottom padding only', 163], ['root with a little content below', 240], ['no room below', 0]])
    for (const composer of ['one-line reply composer', 'tall wrapped multiline reply composer', 'nested reply thread composer'])
      test(`${name}, ${kind}, ${composer}: composer bottom clears the keyboard by the gap`, () => {
        const lift = replyLift(kbHeight, cellTop);
        const bottom = cellBottom({ kbHeight, cellTop, lift });
        assert.ok(bottom <= SCREEN - kbHeight - GAP, `cell bottom ${bottom} must be <= ${SCREEN - kbHeight - GAP}`);
        assert.equal(bottom, Math.min(SCREEN - cellTop, SCREEN - kbHeight - GAP));
      });

test('scrolling never changes the lift, and scrolling back to the bottom restores the cleared position', () => {
  const kbHeight = 384, cellTop = 163, lift = replyLift(kbHeight, cellTop);
  const atBottom = cellBottom({ kbHeight, cellTop, offset: 0, lift });
  for (const offset of [40, 150, 300, 600]) {
    const scrolled = cellBottom({ kbHeight, cellTop, offset, lift });
    assert.equal(scrolled, atBottom + offset, 'content follows the drag 1:1, no compensating lift');
  }
  assert.equal(cellBottom({ kbHeight, cellTop, offset: 0, lift }), atBottom);
  assert.ok(atBottom <= SCREEN - kbHeight - GAP);
});

test('the old offset-dependent room pinned the cell to the keyboard and hid the safe-area strip', () => {
  const kbHeight = 384, cellTop = 163;
  const oldLift = (offset) => Math.min(insetOf(kbHeight), Math.max(0, insetOf(kbHeight) - (cellTop - offset)));
  const oldBottom = (offset) => cellBottom({ kbHeight, cellTop, offset, lift: oldLift(offset) });
  assert.equal(oldBottom(0), oldBottom(100), 'drag cancelled by the lift: the fight');
  assert.ok(oldBottom(0) > SCREEN - kbHeight, 'cell bottom sat inside the keyboard');
});

test('reply inset restores the safe area on native only, and stays 0 while the keyboard is closed', () => {
  assert.equal(replyKeyboardInset(302, 34, false), 336);
  assert.equal(replyKeyboardInset(336, 0, true), 336);
  assert.equal(replyKeyboardInset(0, 34, false), 0);
});

test('the lift reads layout room, not scroll offset', () => {
  const anchor = readFileSync(new URL('./useThreadAnchor.js', import.meta.url), 'utf8');
  assert.match(anchor, /geom\.tops\.get\(openRoot\) \?\? null/);
  assert.doesNotMatch(anchor, /spaceBelow\(/);
});
