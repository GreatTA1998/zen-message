import test from 'node:test';
import assert from 'node:assert/strict';
import { anchorDateFor, nextSummary, summaryWhenLabel, anchorWeekday } from './notifications/time.js';
import { clockLabel } from './delivery.js';
import { holdDigest, release, setSummaryInterval } from './notifications/schedule.js';

const JST = -540;
const PST = 480; // UTC-8
const at = (y, m, d, h, min, off = JST) => Date.UTC(y, m - 1, d, h, min) + off * 60000;
const iso = (ms, off = JST) => {
  const l = new Date(ms - off * 60000);
  return l.toISOString().slice(0, 16);
};

test('missing interval stays daily', () => {
  const now = at(2026, 12, 30, 12, 0);
  assert.equal(nextSummary(now, 19, 0, JST).getTime(), at(2026, 12, 30, 19, 0));
  assert.equal(nextSummary(now, 19, 0, JST, 1, '2026-12-20').getTime(), at(2026, 12, 30, 19, 0));
});

test('every 2, 3 and 7 days step calendar days from the anchor', () => {
  const anchor = '2026-12-30';
  const now = at(2026, 12, 30, 20, 0); // after today's 19:00
  assert.equal(iso(nextSummary(now, 19, 0, JST, 2, anchor).getTime()), '2027-01-01T19:00');
  assert.equal(iso(nextSummary(now, 19, 0, JST, 3, anchor).getTime()), '2027-01-02T19:00');
  assert.equal(iso(nextSummary(now, 19, 0, JST, 7, anchor).getTime()), '2027-01-06T19:00');
});

test('anchor in the past still lands on the cadence', () => {
  const now = at(2027, 1, 10, 8, 0);
  // anchor Dec 30, every 3 days: Dec 30, Jan 2, 5, 8, 11
  assert.equal(iso(nextSummary(now, 19, 0, JST, 3, '2026-12-30').getTime()), '2027-01-11T19:00');
});

test('changing the interval anchors the next upcoming clock time', () => {
  const before = at(2026, 12, 30, 12, 0);
  const after = at(2026, 12, 30, 20, 0);
  assert.equal(anchorDateFor(before, 19, 0, JST), '2026-12-30');
  assert.equal(anchorDateFor(after, 19, 0, JST), '2026-12-31');
  assert.equal(anchorWeekday('2026-12-30'), 3); // Wednesday
});

test('recipient timezone, not UTC, decides the calendar day', () => {
  // 2026-12-30 23:30 JST is still Dec 30 in Tokyo, already next day? 23:30 JST = 14:30 UTC Dec 30.
  const now = at(2026, 12, 30, 23, 30, JST);
  assert.equal(iso(nextSummary(now, 19, 0, JST, 2, '2026-12-30').getTime()), '2027-01-01T19:00');
  // Same instant in UTC-8 is Dec 30 06:30, before 19:00, and anchor today is still ahead.
  const same = now;
  assert.equal(iso(nextSummary(same, 19, 0, PST, 2, '2026-12-30').getTime(), PST), '2026-12-30T19:00');
});

test('DST spring-forward keeps the local clock time', () => {
  // US DST starts 2027-03-14. Use device zone by setting TZ.
  const prev = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  try {
    const now = new Date(2027, 2, 13, 20, 0); // after 19:00 on Mar 13
    const next = nextSummary(now, 19, 0, null, 2, '2027-03-13');
    assert.equal(next.getHours(), 19);
    assert.equal(next.getDate(), 15);
    assert.equal(next.getMonth(), 2);
  } finally {
    if (prev == null) delete process.env.TZ; else process.env.TZ = prev;
  }
});

test('top bar label is the time when daily, otherwise the next summary weekday', () => {
  const now = new Date(at(2026, 12, 30, 12, 0)); // Wednesday
  assert.equal(summaryWhenLabel({ dayHour: 19, dayMinute: 0 }, now, JST, clockLabel), '19:00');
  assert.equal(summaryWhenLabel({ dayHour: 19, dayMinute: 0, intervalDays: 1 }, now, JST, clockLabel), '19:00');
  // every 3 days anchored today, still before 19:00 → today Wednesday
  assert.equal(summaryWhenLabel({ dayHour: 19, dayMinute: 0, intervalDays: 3, anchorDate: '2026-12-30' }, now, JST, clockLabel), 'Wed 19:00');
  const later = new Date(at(2026, 12, 31, 12, 0)); // Thursday, next cadence day is Jan 2 Saturday
  assert.equal(summaryWhenLabel({ dayHour: 19, dayMinute: 0, intervalDays: 3, anchorDate: '2026-12-30' }, later, JST, clockLabel), 'Sat 19:00');
});

test('changing interval moves held zen messages and the pending summary', () => {
  const now = at(2026, 12, 30, 12, 0);
  const state = {
    mode: 'batched', dailySummary: true, dayHour: 19, dayMinute: 0, offsetMinutes: JST,
    messages: [{ id: 'm1', intent: 'anytime', visible: false, direction: 'in', createdAt: now, contactName: 'A' }],
    notify: [{ messageId: 'm1', intent: 'anytime', status: 'pending', dueAt: at(2026, 12, 30, 19, 0) }],
    digest: { at: at(2026, 12, 30, 19, 0), messageIds: [], presented: false, summary: true },
  };
  const changed = setSummaryInterval(state, 3, now, JST, '2026-12-30');
  assert.equal(changed.state.intervalDays, 3);
  assert.equal(changed.state.anchorDate, '2026-12-30');
  assert.equal(changed.state.notify[0].dueAt, at(2026, 12, 30, 19, 0));
  const later = at(2026, 12, 30, 19, 0);
  const released = release(changed.state, later);
  assert.equal(iso(released.state.digest.at), '2027-01-02T19:00');
  assert.equal(released.state.intervalDays, 3);
});
