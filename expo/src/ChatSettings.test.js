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
  assert.doesNotMatch(settings, /scrollTo\(\{\s*y,/);
});

test('R35: every wheel item commits — drag-end when no momentum + momentum-end', () => {
  assert.match(settings, /onScrollEndDrag=\{endDrag\}/);
  assert.match(settings, /onMomentumScrollEnd=\{settle\}/);
  assert.match(settings, /shouldSettleOnDragEnd\(e\.nativeEvent\.velocity\?\.y\)/);
  assert.match(settings, /committedWheelValue\(/);
  assert.match(picker, /export const committedWheelValue/);
  assert.match(picker, /export const shouldSettleOnDragEnd/);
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
