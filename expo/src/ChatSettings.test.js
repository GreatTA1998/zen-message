import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const settings = readFileSync(new URL('./ChatSettings.js', import.meta.url), 'utf8');
const picker = readFileSync(new URL('./schedulePicker.js', import.meta.url), 'utf8');
const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
const composer = readFileSync(new URL('./ComposerFooter.js', import.meta.url), 'utf8');

test('schedule picker is FlatList snap wheel with bounce off (R30)', () => {
  assert.match(settings, /FlatList/);
  assert.match(settings, /snapToInterval=\{WHEEL_ROW\}/);
  assert.match(settings, /decelerationRate="fast"/);
  assert.match(settings, /bounces=\{false\}/);
  assert.match(settings, /alwaysBounceVertical=\{false\}/);
  assert.match(settings, /overScrollMode="never"/);
  assert.match(settings, /onMomentumScrollEnd=\{settle\}/);
  assert.match(settings, /getItemLayout/);
  assert.match(settings, /contentOffset=\{\{ x: 0, y: startY \}\}/);
  assert.match(settings, /testID="schedule-hour"/);
  assert.match(settings, /testID="schedule-minute"/);
  assert.match(settings, /HOURS12/);
  assert.match(settings, /MINUTES5/);
  assert.match(settings, /fallback=\{8\}/);
  assert.match(picker, /MINUTE_STEP = 5/);
  assert.match(picker, /WHEEL_ROWS = 7/);
  assert.doesNotMatch(pkg, /@react-native-community\/datetimepicker/);
  assert.doesNotMatch(settings, /import \{[^}]*ScrollView/);
  assert.doesNotMatch(settings, /onScrollEndDrag|shouldSettleOnDragEnd|committedWheelValue/);
  assert.doesNotMatch(settings, /DAY_HOURS|requestAnimationFrame/);
  assert.doesNotMatch(settings, /scrollTo\(\{\s*y,/);
});

test('R35: AM/PM tap selects both; hours/minutes stay momentum wheels', () => {
  assert.match(settings, /testID="schedule-meridiem"/);
  assert.match(settings, /schedule-meridiem-\$\{mer\}/);
  assert.match(settings, /MERIDIEMS\.map/);
  assert.match(settings, /onPress=\{\(\) => commit\(hour12, minute, mer\)\}/);
  assert.match(settings, /<Wheel testID="schedule-hour"/);
  assert.match(settings, /<Wheel testID="schedule-minute"/);
  assert.doesNotMatch(settings, /values=\{MERIDIEMS\}|<Wheel testID="schedule-meridiem"/);
  assert.doesNotMatch(picker, /committedWheelValue|shouldSettleOnDragEnd/);
});

test('R34: outside tap / Escape closes menus; receive-by shares screen backdrop', () => {
  assert.match(chat, /testID="menu-backdrop"/);
  assert.match(chat, /Escape/);
  assert.match(chat, /BackHandler/);
  assert.match(chat, /contactMenuId \|\| timesOpen/);
  assert.match(chat, /timesOpen && \{ zIndex: 5 \}/);
  assert.match(chat, /onTimesOpenChange/);
  assert.match(composer, /timesOpen = false, onTimesOpenChange/);
  assert.match(composer, /testID="scheduled-choices"/);
  assert.match(chat, /schedule-popover/);
  assert.doesNotMatch(settings, /hasNativeDateTimePicker/);
});
