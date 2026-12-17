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
