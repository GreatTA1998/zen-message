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
  assert.match(chat, /menuOpen = scheduleOpen \|\| accountOpen, layerOpen = menuOpen \|\| Boolean\(msgMenu/);
  assert.doesNotMatch(chat, /timesOpen|ScheduledChoices/);
  assert.match(composer, /\{timesOpen \? <ScheduledChoices[^\n]*setTimesOpen\(false\)/);
  assert.match(composer, /testID="scheduled-choices"/);
  assert.match(chat, /schedule-popover/);
  assert.doesNotMatch(chat, /zIndex: 5/);
  assert.doesNotMatch(settings, /hasNativeDateTimePicker/);
});

test('defer time picker overlays messages without changing the composer height', () => {
  assert.match(composer, /choices: \{ position: 'absolute', bottom: '100%'[^}]*backgroundColor: tk\.composer\.expanded/);
  assert.ok(composer.indexOf('{timesOpen ? <ScheduledChoices') < composer.indexOf('<Shell '));
  assert.doesNotMatch(chat, /deferStage/);
  assert.ok(chat.indexOf('testID="menu-backdrop"') > chat.indexOf('testID="thread"'));
  assert.ok(chat.indexOf('testID="menu-backdrop"') < chat.indexOf('styles.footer'));
});

test('menus share one root layer above header and thread; backdrop catches every outside tap', () => {
  const layer = chat.slice(chat.indexOf('testID="menu-layer"'));
  assert.match(chat, /layer: \{ \.\.\.StyleSheet\.absoluteFill, zIndex: 10 \}/);
  assert.ok(chat.indexOf('testID="menu-layer"') > chat.indexOf('testID="thread"'));
  for (const id of ['menu-backdrop', 'schedule-popover', 'account-popover', 'attach-popover']) assert.ok(layer.includes(id), id);
  assert.doesNotMatch(composer, /attachPopover|setAttachOpen/);
});

test('ZMB-35 account menu: ⋮ hides Delete, typed-name confirm, stepped slider, diagnostics panel; bold and OTA line gone', async () => {
  const { nameMatches } = await import('./people.js');
  assert.ok(nameMatches('  Elton ', 'Elton'));
  assert.ok(nameMatches('Mary  Ann', 'Mary Ann'));
  assert.ok(!nameMatches('elton', 'Elton'));
  assert.ok(!nameMatches('', ''));
  assert.match(settings, /<MenuMoreRow testID="logout-row" moreID="account-more"/);
  assert.match(readFileSync(new URL('./MenuMoreRow.js', import.meta.url), 'utf8'), /more-horizontal/);
  assert.match(settings, /\{more \? <Pressable testID="delete-account-button"[^\n]*onPress=\{onDeleteAccount\}/);
  assert.match(settings, /disabled=\{!ok\}/);
  assert.match(settings, /Type <Text style=\{\{ fontWeight: '700' \}\}>\{name\}<\/Text> to confirm\./);
  assert.match(settings, /PanResponder\.create/);
  assert.match(settings, /track: \{[^}]*height: 3/);
  assert.match(settings, /tick: \{[^}]*width: 2, height: 10/);
  assert.match(settings, /thumb: \{[^}]*width: 22, height: 22[^}]*boxShadow/);
  assert.match(settings, /fontSmall: \{ color: ink, fontSize: 14/);
  assert.match(settings, /fontBig: \{ color: ink, fontSize: 22/);
  // Consolidated menu: no Remove photo / Show diagnostics rows; diagnostics live inside Give feedback.
  assert.doesNotMatch(settings, /remove-photo|show-diagnostics|diagnostics|Report a bug/);
  assert.match(settings, /'bug-report-button', 'Give feedback'/);
  assert.match(settings, /onPress=\{hasPhoto \? onPhotoOptions : \(\) => onPhoto\(false\)\}/);
  assert.match(settings, /testID="profile-photo-preview"/);
  assert.match(settings, /testID="photo-change".*Change photo/);
  assert.match(settings, /testID="photo-remove".*styles\.menuTextAlert\]}>Remove photo/);
  const feedback = readFileSync(new URL('./BugReportSheet.js', import.meta.url), 'utf8');
  assert.match(feedback, /<Text style=\{styles\.title\}>Give feedback<\/Text>/);
  assert.match(feedback, /testID="show-diagnostics"/);
  assert.match(feedback, /Clipboard\.setStringAsync\(diagText\)/);
  assert.ok(feedback.indexOf('testID="bug-send"') < feedback.indexOf('testID="show-diagnostics"'), 'Diagnostics sits at the bottom, after Send');
  assert.match(chat, /<PhotoOptionsSheet visible=\{photoOptions\}/);
  assert.doesNotMatch(settings, /bold-font|Bold font|boldBox|app-build-line|updateTitle/);
  assert.doesNotMatch(readFileSync(new URL('./fontPrefs.js', import.meta.url), 'utf8'), /bold/);
  assert.doesNotMatch(pkg, /slider/i);
  assert.match(chat, /onDeleteAccount=\{\(\) => \{ setAccountOpen\(false\); setDeleting\(true\); \}\}/);
  assert.match(chat, /<DeleteAccountSheet visible=\{deleting\} name=\{String\(inbox\?\.user\?\.firstName \|\| myCode/);
  assert.match(chat, /testID="photo-viewer-close"[^\n]*<GlassPill colorScheme="dark" style=\{styles\.photoViewerGlass\}><Feather name="x"/);
  assert.match(chat, /testID="photo-viewer" accessibilityRole="button" accessibilityLabel="Close photo" onPress=\{\(\) => \{ setPhotoViewerUri\(null\); setPhotoViewerRef\(null\); \}\}/);
});

test('account menu: Log out row holds More, with Delete account directly below and separate hit areas', () => {
  const account = settings.slice(settings.indexOf('export function AccountMenu'), settings.indexOf('function FontSlider'));
  const identity = account.slice(account.indexOf('<View style={[styles.idRow, styles.identityRow]}>'));
  const identityEnd = identity.indexOf('</View>');
  assert.ok(identityEnd > 0);
  const identityRow = identity.slice(0, identityEnd);
  assert.match(identityRow, /testID="profile-photo"/);
  assert.match(identityRow, /testID="account-id"[^]*onLongPress=/);
  assert.doesNotMatch(identityRow, /account-more|delete-account-button/);

  const start = account.indexOf('<MenuMoreRow testID="logout-row"');
  assert.ok(start >= 0);
  const end = account.indexOf('</MenuMoreRow>', start) + '</MenuMoreRow>'.length;
  const row = account.slice(start, end);
  assert.match(row, /menuPress\(styles, 'logout-button', 'Log out', onLogout, \[styles.menuRow, styles.logoutButton\]\)/);
  assert.match(row, /moreID="account-more"/);
  assert.match(row, /expanded=\{more\}/);
  assert.match(row, /onToggle=\{\(\) => setMore\(\(v\) => !v\)\}/);
  const shared = readFileSync(new URL('./MenuMoreRow.js', import.meta.url), 'utf8');
  const moreButton = shared.match(/<Pressable testID=\{moreID\}[^\n]*/)[0];
  assert.match(moreButton, /accessibilityLabel="More"/);
  assert.match(moreButton, /accessibilityState=\{\{ expanded \}\}/);
  assert.match(moreButton, /tap\(styles.more\)/);
  assert.doesNotMatch(moreButton, /hitSlop/);
  assert.match(account.slice(end), /^\s*\{more \? <Pressable testID="delete-account-button"[^\n]*onPress=\{onDeleteAccount\}[^\n]*>Delete account/);
  assert.match(shared, /row: \{ flexDirection: 'row', alignItems: 'stretch' \}/);
  assert.match(settings, /logoutButton: \{ flex: 1, minWidth: 0, minHeight: 44/);
  assert.match(shared, /more: \{ width: 46, minHeight: 44, flexShrink: 0/);
});
