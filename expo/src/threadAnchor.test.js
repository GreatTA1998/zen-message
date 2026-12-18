import test from 'node:test';
import assert from 'node:assert/strict';
import { plan } from './threadAnchor.js';

test('scrolled up: compensate by the full delta, no animation, so the parent stays fixed', () => {
  assert.deepEqual(plan(120, 342.5), { scroll: 342.5, animate: false });
  assert.deepEqual(plan(462.5, -342.5), { scroll: -342.5, animate: false });
});

test('at the bottom: no scroll, the parent moves by delta with the keyboard-shift animation', () => {
  assert.deepEqual(plan(0, 342.5), { scroll: 0, animate: true });
  assert.deepEqual(plan(0, -342.5), { scroll: 0, animate: true });
});

test('no height change: nothing happens', () => {
  assert.deepEqual(plan(0, 0), { scroll: 0, animate: false });
});

import { readFileSync } from 'node:fs';
import { holdAt, nextHold } from './threadAnchor.js';
import { KEYBOARD_SHIFT_TIMING } from './keyboardTiming.js';

test('native hold has the web shift sign: +delta on open draws the parent back down, -delta on close draws it back up', () => {
  assert.equal(nextHold(0, 342.5), 342.5);
  assert.equal(nextHold(0, -342.5), -342.5);
  assert.equal(nextHold(20, -50), -30);
});

test('native hold releases from the drawn-back position to 0 with cubic ease-out, keeping its sign throughout', () => {
  const d = KEYBOARD_SHIFT_TIMING.duration;
  assert.equal(holdAt(120, 0, d), 120);
  assert.equal(holdAt(120, d / 4, d), 120 * 0.75 ** 3);
  assert.equal(holdAt(120, d / 2, d), 120 * 0.5 ** 3);
  assert.equal(holdAt(120, (3 * d) / 4, d), 120 * 0.25 ** 3);
  assert.equal(holdAt(-120, d / 2, d), -120 * 0.5 ** 3);
  assert.equal(holdAt(120, d, d), 0);
  assert.equal(holdAt(120, d * 2, d), 0);
  const samples = [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1].map((f) => holdAt(120, f * d, d));
  for (let i = 1; i < samples.length; i++) assert.ok(samples[i] <= samples[i - 1] && samples[i] >= 0);
});

test('native hold release runs over KEYBOARD_SHIFT_TIMING.duration', () => {
  const src = readFileSync(new URL('./useThreadAnchor.js', import.meta.url), 'utf8');
  assert.match(src, /duration = KEYBOARD_SHIFT_TIMING\.duration/);
  assert.match(src, /holdAt\(from, now - start, duration\)/);
  assert.equal(holdAt(100, KEYBOARD_SHIFT_TIMING.duration / 2, KEYBOARD_SHIFT_TIMING.duration), 12.5);
});
