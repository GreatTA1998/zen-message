import assert from 'node:assert/strict';
import test from 'node:test';
import { TIME_GAP_MS, formatTimeDivider, shouldShowTimeDivider, timeDividerMap } from './timeDividers.js';

test('shouldShowTimeDivider triggers on first message, >=30 min gap, or calendar day change', () => {
  const baseTime = new Date(2026, 11, 18, 9, 0, 0).getTime();
  assert.equal(shouldShowTimeDivider(null, baseTime), true);
  assert.equal(shouldShowTimeDivider(baseTime, baseTime + 5 * 60 * 1000), false);
  assert.equal(shouldShowTimeDivider(baseTime, baseTime + TIME_GAP_MS - 1000), false);
  assert.equal(shouldShowTimeDivider(baseTime, baseTime + TIME_GAP_MS), true);

  const lateNight = new Date(2026, 11, 17, 23, 55, 0).getTime();
  const afterMidnight = new Date(2026, 11, 18, 0, 5, 0).getTime();
  assert.equal(shouldShowTimeDivider(lateNight, afterMidnight), true);
  assert.equal(shouldShowTimeDivider(baseTime, null), false);
});

test('formatTimeDivider formats Today, Yesterday, same-year, and prior-year timestamps', () => {
  const now = new Date(2026, 11, 18, 10, 30, 0).getTime();
  const todayMsg = new Date(2026, 11, 18, 8, 42, 0).getTime();
  const yestMsg = new Date(2026, 11, 17, 17, 14, 0).getTime();
  const olderSameYear = new Date(2026, 11, 15, 15, 20, 0).getTime();
  const prevYear = new Date(2025, 10, 9, 9, 5, 0).getTime();

  assert.deepEqual(formatTimeDivider(todayMsg, now), { day: 'Today', time: '8:42 AM', label: 'Today 8:42 AM' });
  assert.deepEqual(formatTimeDivider(yestMsg, now), { day: 'Yesterday', time: '5:14 PM', label: 'Yesterday 5:14 PM' });
  assert.deepEqual(formatTimeDivider(olderSameYear, now), { day: 'Dec 15,', time: '3:20 PM', label: 'Dec 15, 3:20 PM' });
  assert.deepEqual(formatTimeDivider(prevYear, now), { day: 'Nov 9, 2025,', time: '9:05 AM', label: 'Nov 9, 2025, 9:05 AM' });
});

test('timeDividerMap marks only burst-starting messages in a chronological feed', () => {
  const now = new Date(2026, 11, 18, 10, 30, 0).getTime();
  const msgs = [
    { id: 'm1', createdAt: new Date(2026, 11, 17, 17, 14, 0).getTime() },
    { id: 'm2', createdAt: new Date(2026, 11, 17, 17, 18, 0).getTime() },
    { id: 'm3', createdAt: new Date(2026, 11, 18, 8, 42, 0).getTime() },
    { id: 'm4', createdAt: new Date(2026, 11, 18, 8, 43, 0).getTime() },
    { id: 'm5', createdAt: new Date(2026, 11, 18, 9, 30, 0).getTime() },
  ];
  const map = timeDividerMap(msgs, now);
  assert.deepEqual([...map.keys()], ['m1', 'm3', 'm5']);
  assert.equal(map.get('m1').label, 'Yesterday 5:14 PM');
  assert.equal(map.get('m3').label, 'Today 8:42 AM');
  assert.equal(map.get('m5').label, 'Today 9:30 AM');
});
