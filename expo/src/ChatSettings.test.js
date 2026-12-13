import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const settings = readFileSync(new URL('./ChatSettings.js', import.meta.url), 'utf8');
const picker = readFileSync(new URL('./schedulePicker.js', import.meta.url), 'utf8');
const actions = readFileSync(new URL('./data/actions.js', import.meta.url), 'utf8');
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
  assert.match(settings, /getItemLayout/);
  assert.match(settings, /contentOffset=\{\{ x: 0, y: startY \}\}/);
  assert.match(settings, /testID="schedule-hour"/);
  assert.match(settings, /testID="schedule-minute"/);
  assert.match(settings, /HOURS24/);
  assert.match(settings, /MINUTES5/);
  assert.match(settings, /fallback=\{19\}/);
  assert.match(picker, /MINUTE_STEP = 5/);
  assert.match(picker, /WHEEL_ROWS = 7/);
  assert.doesNotMatch(pkg, /@react-native-community\/datetimepicker/);
  assert.doesNotMatch(settings, /import \{[^}]*ScrollView/);
  assert.doesNotMatch(settings, /onScrollEndDrag|shouldSettleOnDragEnd|onMomentumScrollEnd/);
  assert.doesNotMatch(settings, /MERIDIEMS|HOURS12|fromParts|toParts|schedule-meridiem/);
  assert.doesNotMatch(settings, /scrollTo\(\{\s*y,/);
});

test('R36: idle-debounce commit + merge-only save + 24h wheels (no AM/PM)', () => {
  assert.match(settings, /valueAtOffset\(y\.current, values\)/);
  assert.match(settings, /WHEEL_IDLE_MS/);
  assert.match(settings, /onScroll=\{onScroll\}/);
  assert.match(settings, /scrollEventThrottle=\{16\}/);
  assert.match(settings, /onChoose\(h, m\)/);
  assert.match(picker, /export const HOURS24/);
  assert.match(picker, /export const valueAtOffset/);
  assert.doesNotMatch(picker, /MERIDIEMS|HOURS12|fromParts|toParts/);
  assert.match(actions, /merge: true/);
  assert.match(actions, /Object\.fromEntries\(Object\.keys\(patch\)/);
  assert.match(chat, /setSchedule\(h, m\)/);
  assert.match(chat, /setPendingClock/);
});

test('R34: outside tap / Escape closes menus; receive-by shares screen backdrop', () => {
  assert.match(chat, /testID="menu-backdrop"/);
  assert.match(chat, /Escape/);
  assert.match(chat, /BackHandler/);
  assert.match(chat, /scheduleOpen \|\| accountOpen \|\| timesOpen/);
  assert.match(chat, /onTimesOpenChange/);
  assert.match(composer, /timesOpen = false, onTimesOpenChange/);
  assert.match(composer, /testID="scheduled-choices"/);
  assert.match(chat, /schedule-popover/);
  assert.doesNotMatch(chat, /zIndex: 5/);
  assert.doesNotMatch(settings, /hasNativeDateTimePicker/);
});

test('menus share one root layer above header and thread; backdrop catches every outside tap', () => {
  const layer = chat.slice(chat.indexOf('testID="menu-layer"'));
  assert.match(chat, /layer: \{ \.\.\.StyleSheet\.absoluteFillObject, zIndex: 10 \}/);
  assert.ok(chat.indexOf('testID="menu-layer"') > chat.indexOf('testID="thread"'));
  for (const id of ['menu-backdrop', 'schedule-popover', 'account-popover', '<ScheduledChoices']) assert.ok(layer.includes(id), id);
  assert.doesNotMatch(composer, /\{timesOpen \? \(/);
  assert.match(chat, /bottom: composerH \+ footBottom \+ keyboardInset/);
});
