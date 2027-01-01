import test from 'node:test';
import assert from 'node:assert/strict';
import { historyForDevice, historyDateLabel, toEntry } from './updateHistory.js';

const doc = (groupId, runtimeVersion, platform, id, createdAt, message = groupId) =>
  toEntry(groupId, { groupId, runtimeVersion, platforms: [platform], updateIds: { [platform]: id }, createdAt, message });

const entries = [
  doc('g3', 'rt-a', 'ios', 'IOS-3', '2027-01-01T12:00:00Z'),
  doc('g2', 'rt-a', 'ios', 'ios-2', '2027-01-01T10:00:00Z'),
  doc('g1', 'rt-a', 'ios', 'ios-1', '2027-01-01T08:00:00Z'),
  doc('a2', 'rt-b', 'android', 'and-2', '2027-01-01T11:00:00Z'),
  doc('old', 'rt-old', 'ios', 'ios-old', '2027-01-01T11:30:00Z'),
];

test('keeps only this platform and runtime, newest first', () => {
  const rows = historyForDevice(entries, { platform: 'ios', runtimeVersion: 'rt-a', updateId: 'ios-2' });
  assert.deepEqual(rows.map((r) => r.groupId), ['g3', 'g2', 'g1']);
  const android = historyForDevice(entries, { platform: 'android', runtimeVersion: 'rt-b', updateId: 'and-2' });
  assert.deepEqual(android.map((r) => [r.groupId, r.marker]), [['a2', 'current']]);
});

test('marks the running update and newer ones as available', () => {
  const rows = historyForDevice(entries, { platform: 'ios', runtimeVersion: 'rt-a', updateId: 'ios-2' });
  assert.deepEqual(rows.map((r) => r.marker), ['available', 'current', null]);
});

test('built-in bundle: updates newer than the build are available', () => {
  const rows = historyForDevice(entries, {
    platform: 'ios', runtimeVersion: 'rt-a', updateId: 'embedded-id', embedded: true, runningCreatedAt: new Date('2027-01-01T09:00:00Z'),
  });
  assert.deepEqual(rows.map((r) => r.marker), ['available', 'available', null]);
});

test('web has no over-the-air updates', () => {
  assert.deepEqual(historyForDevice(entries, { platform: 'web' }), []);
});

test('date label uses the given time zone', () => {
  assert.equal(historyDateLabel('2027-01-01T14:36:00Z', 'en-US', 'Asia/Taipei'), 'Jan 1, 10:36 PM');
});
