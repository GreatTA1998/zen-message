import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const settings = readFileSync(new URL('./ChatSettings.js', import.meta.url), 'utf8');
const picker = readFileSync(new URL('./schedulePicker.js', import.meta.url), 'utf8');
const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');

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

test('account menu offers Link Google / Link Apple (R33)', () => {
  assert.match(settings, /linked-accounts-row/);
  assert.match(settings, /link-google/);
  assert.match(settings, /link-apple/);
  assert.match(settings, /onLinkProvider/);
  assert.match(chat, /onLinkProvider/);
});
