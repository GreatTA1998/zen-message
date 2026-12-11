import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOURS12, MERIDIEMS, MINUTES5, WHEEL_ROW, WHEEL_ROWS,
  fromParts, initialIndex, initialOffsets, snapMinute, toParts, wheelY,
} from './schedulePicker.js';

test('R21: picker math centers saved 8:00 AM — never index of hour 1', () => {
  const off = initialOffsets(8, 0);
  assert.equal(off.parts.hour12, 8);
  assert.equal(off.parts.meridiem, 'AM');
  assert.equal(off.parts.minute, 0);
  assert.equal(initialIndex(HOURS12, 8, 8), 7);
  assert.equal(off.hour, wheelY(7));
  assert.notEqual(off.hour, wheelY(0)); // y=0 would center hour "1" (the 1 AM/PM bug)
  assert.equal(HOURS12[0], 1);
  assert.equal(WHEEL_ROWS >= 7, true);
  assert.equal(WHEEL_ROW, 36);
  assert.deepEqual(MINUTES5, [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
  assert.deepEqual(MERIDIEMS, ['AM', 'PM']);
});

test('R21: unset/invalid clock falls back to 8:00 AM centered', () => {
  assert.deepEqual(toParts(undefined, undefined), { hour12: 8, minute: 0, meridiem: 'AM' });
  assert.equal(initialOffsets(null, null).hour, wheelY(7));
  assert.equal(snapMinute(19), 20);
  assert.equal(snapMinute(7), 5);
  assert.deepEqual(fromParts(8, 0, 'AM'), { hour: 8, minute: 0 });
  assert.deepEqual(fromParts(7, 5, 'PM'), { hour: 19, minute: 5 });
  assert.deepEqual(fromParts(12, 0, 'AM'), { hour: 0, minute: 0 });
  assert.deepEqual(fromParts(12, 0, 'PM'), { hour: 12, minute: 0 });
});

test('R35: AM and PM both selectable via fromParts; hour/minute indices intact', () => {
  assert.deepEqual(fromParts(8, 0, 'AM'), { hour: 8, minute: 0 });
  assert.deepEqual(fromParts(8, 0, 'PM'), { hour: 20, minute: 0 });
  assert.equal(initialIndex(HOURS12, 1, 8), 0);
  assert.equal(initialIndex(HOURS12, 12, 8), 11);
  assert.equal(initialIndex(MINUTES5, 0, 0), 0);
  assert.equal(initialIndex(MINUTES5, 55, 0), 11);
});
