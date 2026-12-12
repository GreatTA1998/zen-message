import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  HOURS24, MINUTES5, WHEEL_IDLE_MS, WHEEL_ROW, WHEEL_ROWS,
  clampHour24, initialIndex, snapMinute, valueAtOffset, wheelY,
} from './schedulePicker.js';

test('R21: picker centers saved 08:00 / 19:00 in 24h wheel', () => {
  assert.equal(wheelY(initialIndex(HOURS24, 8, 19)), wheelY(8));
  assert.equal(wheelY(initialIndex(HOURS24, 19, 19)), wheelY(19));
  assert.equal(initialIndex(HOURS24, 8, 19), 8);
  assert.notEqual(wheelY(initialIndex(HOURS24, 8, 19)), wheelY(0));
  assert.equal(HOURS24[0], 0);
  assert.equal(HOURS24[23], 23);
  assert.equal(WHEEL_ROWS >= 7, true);
  assert.equal(WHEEL_ROW, 36);
  assert.deepEqual(MINUTES5, [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
});

test('R21: unset/invalid clock falls back to 19:00 centered', () => {
  assert.equal(clampHour24(undefined), 19);
  assert.equal(wheelY(initialIndex(HOURS24, clampHour24(null), 19)), wheelY(19));
  assert.equal(snapMinute(19), 20);
  assert.equal(snapMinute(7), 5);
  assert.deepEqual({ hour: clampHour24(21), minute: snapMinute(45) }, { hour: 21, minute: 45 });
});

test('R36: idle-debounce commits every hour/minute; saved 24h values round-trip', async () => {
  const idleCommit = (values, from, offsetY, ms = 20) => new Promise((resolve) => {
    let cur = from, t = null;
    const move = (y) => {
      clearTimeout(t);
      t = setTimeout(() => {
        const next = valueAtOffset(y, values);
        if (next !== cur) cur = next;
        resolve(cur);
      }, ms);
    };
    move(offsetY + 4);
    move(offsetY);
  });
  for (const values of [HOURS24, MINUTES5]) {
    for (let i = 0; i < values.length; i += 1) {
      assert.equal(valueAtOffset(wheelY(i), values), values[i]);
      const from = values[(i + 1) % values.length];
      assert.equal(await idleCommit(values, from, wheelY(i)), values[i]);
    }
  }
  // Existing stored dayHour/dayMinute display at the same indices
  assert.equal(clampHour24(9), 9);
  assert.equal(snapMinute(30), 30);
  assert.equal(WHEEL_IDLE_MS, 80);
});
