import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { clockLabel, summaryAt } from './delivery.js';

const settings = readFileSync(new URL('./ChatSettings.js', import.meta.url), 'utf8');
const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
const picker = readFileSync(new URL('./schedulePicker.js', import.meta.url), 'utf8');
const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8');

test('schedule picker is 12h+AM/PM+5min FlatList snap wheel (R30)', () => {
  assert.match(settings, /FlatList/);
  assert.match(settings, /snapToInterval=\{WHEEL_ROW\}/);
  assert.match(settings, /getItemLayout/);
  assert.match(settings, /contentOffset=\{\{ x: 0, y: startY \}\}/);
  assert.match(settings, /onContentSizeChange/);
  assert.match(settings, /onMomentumScrollEnd=\{settle\}/);
  assert.match(settings, /onScrollEndDrag=\{endDrag\}/);
  assert.match(settings, /shouldSettleOnDragEnd/);
  assert.match(settings, /testID="schedule-hour"/);
  assert.match(settings, /testID="schedule-minute"/);
  assert.match(settings, /testID="schedule-meridiem"/);
  assert.match(settings, /HOURS12/);
  assert.match(settings, /MINUTES5/);
  assert.match(settings, /MERIDIEMS/);
  assert.match(settings, /fallback=\{8\}/);
  assert.match(picker, /MINUTE_STEP = 5/);
  assert.match(picker, /WHEEL_ROWS = 7/);
  assert.doesNotMatch(pkg, /@react-native-community\/datetimepicker/);
  assert.doesNotMatch(settings, /import \{[^}]*ScrollView/);
  assert.doesNotMatch(settings, /DAY_HOURS|requestAnimationFrame/);
  // JS scrollTo on every drag-end cancelled flings; native snap owns alignment.
  assert.doesNotMatch(settings, /scrollTo\(\{\s*y,/);
});

test('Focus summary chrome is Summary at <locale time> without overflow', () => {
  const expected = new Date(2000, 0, 1, 8, 0).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  assert.equal(clockLabel(8, 0), expected);
  assert.equal(summaryAt(8, 0), `Summary at ${expected}`);
  assert.match(chat, /summaryAt\(/);
  assert.doesNotMatch(chat, /receiving summary at/);
  assert.match(chat, /ellipsizeMode="tail"/);
  assert.match(chat, /schedulePopover/);
});
