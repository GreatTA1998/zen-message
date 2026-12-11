import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOURS12, MERIDIEMS, MINUTES5, WHEEL_ROW, WHEEL_ROWS,
  fromParts, hasNativeDateTimePicker, initialIndex, initialOffsets, shouldSettleOnDragEnd, snapMinute, toParts, wheelY,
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

test('native DateTimePicker is feature-detected and absent on TF17-class binaries', () => {
  assert.equal(hasNativeDateTimePicker({}), false);
  assert.equal(hasNativeDateTimePicker({ RNDateTimePicker: {} }), true);
});

test('R30: drag-end settles only when fling velocity is near zero', () => {
  assert.equal(shouldSettleOnDragEnd(0), true);
  assert.equal(shouldSettleOnDragEnd(undefined), true);
  assert.equal(shouldSettleOnDragEnd(0.01), true);
  assert.equal(shouldSettleOnDragEnd(0.2), false);
  assert.equal(shouldSettleOnDragEnd(-0.5), false);
});
