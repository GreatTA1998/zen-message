import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { clockLabel, summaryAt } from './delivery.js';

const settings = readFileSync(new URL('./ChatSettings.js', import.meta.url), 'utf8');
const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8');

test('schedule wheel is tall, midnight-based, scrolls selection, and stays JS-only', () => {
  assert.match(settings, /export const WHEEL_ROW = 40/);
  assert.match(settings, /export const WHEEL_ROWS = 7/);
  assert.match(settings, /snapToInterval=\{WHEEL_ROW\}/);
  assert.match(settings, /values\.indexOf\(8\)/);
  assert.match(settings, /DAY_HOURS/);
  assert.match(settings, /testID="schedule-hour"/);
  assert.match(settings, /testID="schedule-minute"/);
  assert.match(settings, /const wheelIndex/);
  assert.match(settings, /const wheelY/);
  assert.doesNotMatch(settings, /datetimepicker|DateTimePicker/);
  assert.doesNotMatch(pkg, /@react-native-community\/datetimepicker/);
});

test('Focus summary chrome is Summary at <locale time> without overflow', () => {
  const expected = new Date(2000, 0, 1, 8, 0).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  assert.equal(clockLabel(8, 0), expected);
  assert.equal(summaryAt(8, 0), `Summary at ${expected}`);
  assert.match(chat, /summaryAt\(/);
  assert.doesNotMatch(chat, /receiving summary at/);
  assert.match(chat, /ellipsizeMode="tail"/);
  assert.match(chat, /numberOfLines=\{1\}/);
  assert.match(chat, /schedulePopover/);
});
