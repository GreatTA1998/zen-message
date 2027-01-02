import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./ThreadMessage.js', import.meta.url), 'utf8');
const screen = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
const nativeFont = readFileSync(new URL('./fontInstall.js', import.meta.url), 'utf8');
const webFont = readFileSync(new URL('./fontInstall.web.js', import.meta.url), 'utf8');

test('bubble body uses non-selectable Text (no TextInput selection hijack) and supports long-press hold menu', () => {
  assert.doesNotMatch(source, /<TextInput/);
  assert.doesNotMatch(source, /<Text[^>]*\bselectable\b/);
  assert.match(source, /noSelect: \{ userSelect: 'none' \}/);
  assert.match(source, /onLongPress/);
  assert.match(source, /delayLongPress=\{320\}/);
  assert.doesNotMatch(source, /Report or block|onReportIncoming|onBlockIncoming|Message actions|zen-mark|zenMark/);
  assert.match(source, /accessibilityLabel="Retry send"/);
  assert.doesNotMatch(screen, /reportContact|blockContact|onReportIncoming|onBlockIncoming|ContactActionsMenu|contactMenuId/);
  assert.match(nativeFont, /TextInput/);
  assert.match(webFont, /TextInput/);
});

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('web and native bubbles both render non-selectable Text with clickable links', () => {
  assert.match(source, /href=\{p\.url\}/);
  assert.match(source, /Linking\.openURL\(url\)/);
  assert.match(source, /<ReactionPills/);
});

test('empty contacts ignore a stale saved pick: no composer, clean add prompt', () => {
  assert.match(screen, /contacts\.find\(\(c\) => normalizeCode\(c\.id\) === normalizeCode\(pickedId\)\)\?\.id \|\| contacts\[0\]\?\.id/);
  assert.match(screen, /contactActive = Boolean\(contact\) &&/);
  assert.match(screen, /Tap \+ new contact to add someone\./);
  assert.match(screen, /\{showComposer \? <View style=\{\[styles\.footer/);
});

test('snackbar clears the measured composer + keyboard and tracks the finger', () => {
  const snack = src('./Snackbar.js');
  assert.match(snack, /bottom: Math\.max\(composerLift\.value, safeBottom\) \+ 8 \+ keyboard\.value/);
  assert.match(snack, /onResponderMove=\{\(e\) => \{ dragY\.value = /);
  assert.match(screen, /composerLift\.value = showComposer \? composerH \+ footBottom : Math\.max\(16, insets\.bottom\)/);
});

test('haptics are native-only and fire on notify toggle, send, and Focus', () => {
  assert.match(src('./feedback.js'), /if \(!web\) Haptics\.impactAsync/);
  assert.match(screen, /tick\('Medium'\); onNotifyAll/);
  assert.match(screen, /focusRequest\.current = req; tick\(\);/);
  assert.match(src('./ComposerFooter.js'), /tick\(\); setDraft\(''\)/);
});

test('composer controls get >=44pt hit areas and pressed feedback; intents stay strictly single-line', () => {
  const composer = src('./ComposerFooter.js');
  assert.match(composer, /flexWrap: 'nowrap'/);
  assert.doesNotMatch(/<TextInput\b[\s\S]*?\/>/.exec(composer)?.[0] ?? '', /numberOfLines/, 'numberOfLines caps the multiline composer so it cannot grow');
  assert.doesNotMatch(composer, /inputHeight|height: inputHeight/, 'a JS-driven fixed height stays stuck: iOS only reports content size on layout');
  assert.doesNotMatch(composer, /maxHeight: 176/, 'a fixed max height caps the composer at a few lines');
  assert.match(composer, /maxHeight: composerInputMax\(room, chrome\)/, 'the cap follows the room left on screen');
  assert.doesNotMatch(composer, /intentTime/);
  for (const id of ['send', 'attach-menu', 'intent-']) assert.match(composer, new RegExp('testID=[{"\x60]*' + id + '.*hitSlop=\\{'));
  assert.match(src('./chatTheme.js'), /export const tap = /);
});

test('keyboard inset eases on the UI thread; live drawing skips React state per point', () => {
  assert.match(src('./useKeyboardInset.js'), /withTiming\(px, keyboardShiftConfig\(duration\)\)/);
  assert.match(screen, /paddingBottom: kbShift\.value/);
  const draw = src('./DrawModal.js');
  assert.doesNotMatch(draw, /setLive/);
  assert.match(draw, /setNativeProps/);
});


test('edge-to-edge bottom: thread runs behind the composer pill and home indicator; keyboard open/closed share one offset', () => {
  assert.match(src('../App.js'), /edges=\{\['top'\]\}/);
  assert.doesNotMatch(src('../App.js'), /edges=\{\['top', 'bottom'\]\}/);
  assert.match(screen, /style=\{\[styles\.footer, \{ bottom: footBottom \}\]\}/);
  assert.match(screen, /paddingTop: \(composerOn \? composerH : 0\) \+ footBottom \+ 16 \}\]/);
  assert.doesNotMatch(screen, /footer: \{[^}]*bottom: 0/);
  assert.match(src('./keyboardOverlap.js'), /containerBottom - top/);;
});

test('chat bubbles and tails are borderless and told apart by fill only', () => {
  assert.doesNotMatch(source, /borderWidth|borderColor|borderStyle|tailStem|tailEdge|zenLine/);
  assert.match(source, /backgroundColor: bubble/);
  assert.match(source, /borderBottomColor: fill/);
  assert.doesNotMatch(src('./chatTheme.js'), /zenLine/);
});

test('chat switch: inverted per-contact thread starts at the newest message with cached rows (no stale, empty, or top flash)', () => {
  const hook = src('./data/thread.js');
  assert.match(screen, /<FlatList [^\n]*key=\{selectedContactId \+ ':' \+ fontScale\} testID="thread" inverted data=\{messages\}/);
  assert.match(screen, /contentOffset\.y \+ layoutMeasurement\.height >= contentSize\.height - 32\) thread\.loadOlder\(\)/);
  assert.doesNotMatch(screen, /onEndReached/);
  assert.doesNotMatch(screen, /scrollToEnd|stickBottom|threadOffset/);
  assert.match(screen, /const all = \[\.\.\.base, \.\.\.pending\];\n\s*return \{ messages: all\.filter\(isRoot\)\.reverse\(\)/);
  assert.match(hook, /store\.current\[key\] \?\? blank\)\.messages/);
  assert.doesNotMatch(hook, /setMessages\(\[\]\)/);
});

test('contact notification indicator is a circular star pill at the bottom-right, separate from the top-right unread count', () => {
  const strip = src('./ContactStrip.js');
  assert.ok(strip.includes('<MaterialCommunityIcons name="star" size={12}'));
  assert.doesNotMatch(strip, /name="bell-ring"|#b3261e/i);
  assert.match(strip, /contactStar: \{ position: 'absolute', zIndex: 1, bottom: -1, right: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: tk.badge.bg,/);
  assert.match(strip, /unreadBadge: \{ position: 'absolute', zIndex: 1, top: -3, right: -3,/);
  // The hidden baseline reference (paddingTop 4 * scale) is gone so names sit ~2pt under the avatars.
  assert.doesNotMatch(strip, /contactBaseline/);
  assert.match(strip, /height: CAPTION_LINE \* scale/);
});

test('messages open a long-press / right-click floating glass menu with timestamp, Reply, Edit, and Delete', () => {
  const trigger = src('./RecursiveMessage.js'), menu = src('./MessageActions.js');
  assert.doesNotMatch(trigger, /more-vertical/);
  assert.match(source, /onOpen=\{onToggleCollapse\}/);
  assert.match(screen, /onLongPress=\{!item\._out && !item\.failed \?/);
  assert.match(menu, /id: 'message-reply', label: 'Reply'/);
  assert.match(menu, /id: 'message-edit', label: 'Edit'/);
  assert.match(menu, /id: 'message-delete', label: 'Delete'/);
  assert.doesNotMatch(menu + source + trigger, /edited|unsent|deleted/i, 'no edited/unsent/deleted marks');
});

test('notify star and group notify toggle follow only the contacts snapshot (no optimistic copy that a stale write can flip back)', () => {
  const strip = src('./ContactStrip.js'), actions = src('./data/actions.js');
  assert.doesNotMatch(screen + strip, /pendingNotify/);
  assert.match(strip, /const override = !!item\.notifyAll;/);
  const setNotify = actions.slice(actions.indexOf('export async function setNotifyAll'), actions.indexOf('/** Merge-only writes'));
  assert.match(setNotify, /updateDoc\(contactRef\(d, me, them\), \{ notifyAll: on === true \}\)/);
  assert.doesNotMatch(setNotify, /getDoc|setDoc/);
});

test('long-press menu survives the touch lift on web, and native bubbles use Pressable onLongPress directly without TextInput hijack', () => {
  assert.match(screen, /swallowLiftClick\.current = web/);
  assert.match(screen, /document\.addEventListener\('click', onClick, true\)/);
  assert.match(screen, /e\.pointerType !== 'touch'/);
  assert.doesNotMatch(source, /useNativeHold/);
  assert.equal((source.match(/delayLongPress=\{320\}/g) || []).length, 2, 'text and media bubbles both support 320ms hold');
});

test('tapping the selected contact again or using the long-press menu toggles notifications for that contact', async () => {
  const { runInNewContext } = await import('node:vm');
  const { parse } = (await import('node:module')).createRequire(import.meta.url)('@babel/parser');
  const traverse = (await import('node:module')).createRequire(import.meta.url)('@babel/traverse').default;
  const strip = src('./ContactStrip.js');

  const first = { id: '10', firstName: 'Mom', status: 'active', notifyAll: false };
  const second = { id: '20', firstName: 'Dad', status: 'active', notifyAll: true };
  const pending = { id: '30', firstName: 'New', status: 'pending-in' };
  const contacts = [first, second, pending];
  const writes = [], opened = [], haptics = [], notices = [];
  const context = {
    contacts, contactMenu: { id: '10', anchor: { x: 0, y: 0, width: 50, height: 50 } },
    panel: 'chat', selectedContactId: '10', contact: first, contactActive: true,
    normalizeCode: (id) => id,
    setPickedId() {}, savePickedContact: async () => {}, setPanel() {},
    openThread: async (id) => { opened.push(id); },
    setNotifyAll: async (id, on) => { writes.push([id, on]); contacts.find((c) => c.id === id).notifyAll = on; },
    setContactMenu() {}, archiveContact() {}, setReporting() {}, block() {}, tick: (kind) => haptics.push(kind), flashNotice: (...args) => notices.push(args),
    replySoonAction: (await import('./data/willReplySoon.js')).replySoonAction, noteReplyLaterTap() {}, setReplyLaterTaps() {}, reportClientError() {}, setReplyLater: async () => {},
  };
const renderPick = () => {
    context.notifyOn = first.notifyAll;
    context.pickContact = runInNewContext('(function (notifyOn) {' + screen.slice(screen.indexOf('const pickContact'), screen.indexOf('const clearNotice')) + '\nreturn pickContact; })(this.notifyOn)', context);
  };
  runInNewContext(screen.slice(screen.indexOf('const notifyFor'), screen.indexOf('const openGroup')) + '\nObject.assign(this, { notifyFor, onNotifyAll });', context);

  let rowsExpression;
  traverse(parse(screen, { sourceType: 'module', plugins: ['jsx'] }), {
    JSXOpeningElement(path) {
      const attrs = path.node.attributes;
      if (attrs.some((a) => a.name?.name === 'testID' && a.value?.value === 'contact-menu')) {
        const rows = attrs.find((a) => a.name?.name === 'rows');
        rowsExpression = screen.slice(rows.value.expression.start, rows.value.expression.end);
      }
    },
  });
  const notifyRow = (id) => {
    context.contactMenu = { ...context.contactMenu, id };
    return runInNewContext(rowsExpression, context).find((row) => row.id === 'contact-notify');
  };

  renderPick();
  context.pickContact(first);
  assert.equal(first.notifyAll, true);
  assert.deepEqual(notices, [['Every message from Mom will notify you', true]]);
  renderPick();
  context.pickContact(first);
  assert.equal(first.notifyAll, false);
  assert.deepEqual(haptics, ['Medium', 'Medium']);
  assert.equal(notices.length, 1);
  assert.deepEqual(writes, [['10', true], ['10', false]]);
  context.pickContact(second);
  assert.deepEqual(opened, ['20']);
  assert.equal(writes.length, 2);
  writes.length = 0;

  assert.match(screen, /onHold=\{\(item, anchor\) => \{ if \(isGroupId\(item\.id\)\) setGroupSheet\(item\.id\); else if \(anchor\) \{ closeMenus\(\); swallowLiftClick\.current = web; setContactMenu\(/);
  assert.equal(notifyRow('10').label, 'Always notify');
  assert.equal(notifyRow('10').toggle.value, false);
  notifyRow('10').onPress();
  assert.equal(notifyRow('10').label, 'Always notify');
  assert.equal(notifyRow('10').toggle.value, true);
  assert.equal(notifyRow('20').label, 'Always notify');
  assert.equal(notifyRow('20').toggle.value, true);
  notifyRow('20').onPress();
  assert.deepEqual(writes, [['10', true], ['20', false]]);
  assert.equal(notifyRow('20').label, 'Always notify');
  assert.equal(notifyRow('20').toggle.value, false);
  assert.equal(notifyRow('30'), undefined);
});
