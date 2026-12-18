import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { composerInputMax, composerRoom, isRoot, messageTime, popoverFrame, repliesByParent, replyLabel } from './replies.js';

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const thread = [
  { id: 'a', body: 'Want to drive up to the mountains?' },
  { id: 'b', body: 'Going to 7/11 soon!' },
  { id: 'r1', parentId: 'a', body: "I'd rather not sit in a car" },
  { id: 'r2', parentId: 'a', body: 'Same' },
  { id: 'r1a', parentId: 'r1', body: 'Yeah 2 hours each way' },
  { id: 'loop', parentId: 'loop', body: 'self-parent never nests in itself' },
];

test('fractal grouping: roots stay in the chat list, replies group under their parent at any depth, in order', () => {
  assert.deepEqual(thread.filter(isRoot).map((m) => m.id), ['a', 'b']);
  const map = repliesByParent(thread);
  assert.deepEqual(map.get('a').map((m) => m.id), ['r1', 'r2']);
  assert.deepEqual(map.get('r1').map((m) => m.id), ['r1a']);
  assert.equal(map.get('b'), undefined);
  assert.equal(map.get('loop'), undefined);
  assert.equal(repliesByParent(null).size, 0);
  assert.deepEqual([0, 1, 2, 5].map(replyLabel), ['reply', '1 reply', '2 replies', '5 replies']);
});

test('arbitrary depth: each nested level narrows 15px, no depth cap', () => {
  assert.match(src('./RecursiveMessage.js'), /nested: \{ marginRight: 15 \}/);
  assert.match(src('./RecursiveMessage.js'), /depth > 0 && styles\.nested/);
  assert.doesNotMatch(src('./replies.js') + src('./RecursiveMessage.js') + src('./ChatScreen.js'), /MAX_DEPTH|maxDepth/);
});

test('action menus (⋯, contact): anchored below their trigger, or above near the bottom, clamped on screen', () => {
  const screen = { width: 402, height: 874 }, anchor = { x: 300, y: 300, width: 80, height: 20 }, base = { screen, top: 62, bottom: 34 };
  const below = popoverFrame({ anchor, width: 300, height: 200, ...base });
  assert.deepEqual([below.top, below.left], [326, 402 - 8 - 300]);
  const top = popoverFrame({ anchor: { ...anchor, y: 80 }, width: 240, height: 200, ...base });
  assert.equal(top.top, 106);
  const bottom = popoverFrame({ anchor: { ...anchor, y: 780 }, width: 240, height: 200, ...base });
  assert.equal(bottom.top, 780 - 6 - 200);
  const tall = popoverFrame({ anchor: { ...anchor, x: 0 }, width: 240, height: 2000, ...base });
  assert.deepEqual([tall.left, tall.top], [8, 326]);
});

test('reply popovers freeze the thread: no header collapse, no keyboard resize, no autofocus; root typing keeps the fullscreen keyboard layout', () => {
  const chat = src('./ChatScreen.js'), rec = src('./RecursiveMessage.js');
  assert.match(chat, /lifted = keyboardInset > 0,/);
  // The top panel hides iff the keyboard is open on native chat, as derived state (no effect, no closeMenus).
  assert.match(chat, /hideChrome = Platform\.OS !== 'web' && lifted && panel === 'chat', stripPad = hideChrome \? 0 : headerH/);
  assert.match(chat, /useDerivedValue\(\(\) => withTiming\(hideChrome \? 1 : 0, KEYBOARD_SHIFT_TIMING\)/);
  assert.match(chat, /translateY: -headerH \* chrome\.value/);
  assert.match(chat, /style=\{\[styles\.top, topFx,/);
  assert.match(chat, /paddingBottom: stripPad \+ 22/);
  assert.match(chat, /composerRoom\(stageH, hideChrome \? insets\.top : headerH/);
  assert.doesNotMatch(chat, /useEffect\([^\n]*hideChrome|hideChrome[^\n]*closeMenus/);
  assert.doesNotMatch(chat, /setNativeProps/);
  assert.match(chat, /pointerEvents=\{replyStack\.length \? 'none' : undefined\} testID="schedule-panel"/);
  assert.match(chat, /footBottom = composerFootBottom/);
  assert.match(chat, /paddingBottom: kbShift\.value/);
  assert.match(chat, /thread=\{threadFor\(item, depth\)\}/);
  assert.doesNotMatch(chat + src('./ComposerFooter.js'), /autoFocus/);
  // ChatScreen never scrolls the thread programmatically.
  assert.doesNotMatch(chat, /scrollToEnd|scrollToOffset|scrollToIndex/);
  assert.match(chat, /const closeReplies = \(depth\) => \{ Keyboard\.dismiss\(\)/);
});

test('replies reuse the same view and composer at every depth and persist parentId', () => {
  const chat = src('./ChatScreen.js');
  assert.match(chat, /renderItem=\{\(\{ item \}\) => renderMessage\(item, 0\)\}/);
  assert.match(chat, /renderMessage=\{\(m\) => renderMessage\(m, depth \+ 1\)\}/);
  assert.match(chat, /<ComposerFooter testID=\{'reply-composer-' \+ depth\} compact[^\n]*onSend=\{\(p\) => send\(p, item\.id\)\}/);
  assert.match(chat, /\.\.\.\(parentId \? \{ parentId \} : \{\}\)/);
  assert.match(src('./data/actions.js'), /parentId: item\.parentId/);
  assert.match(src('../../firestore.rules'), /'routedAt', 'parentId'\]/);
  assert.doesNotMatch(src('./RecursiveMessage.js'), /tap outside|to close/i);
});

test('timestamp: relative under 30 days, a date from 30 days on (year only when not this year)', () => {
  const now = new Date(2026, 11, 13, 12, 0, 0).getTime(), ago = (ms) => now - ms, M = 60e3, H = 60 * M, D = 24 * H;
  assert.deepEqual([0, 30e3, 59e3].map((x) => messageTime(ago(x), now)), ['just now', 'just now', 'just now']);
  assert.deepEqual([M, 5 * M, 59 * M].map((x) => messageTime(ago(x), now)), ['1m ago', '5m ago', '59m ago']);
  assert.deepEqual([H, 2 * H, 23 * H].map((x) => messageTime(ago(x), now)), ['1h ago', '2h ago', '23h ago']);
  assert.deepEqual([D, 3 * D, 6 * D].map((x) => messageTime(ago(x), now)), ['1d ago', '3d ago', '6d ago']);
  assert.deepEqual([7 * D, 14 * D, 29 * D].map((x) => messageTime(ago(x), now)), ['1w ago', '2w ago', '4w ago']);
  assert.equal(messageTime(ago(30 * D), now), 'Nov 13');
  assert.equal(messageTime(new Date(2026, 10, 12, 9).getTime(), now), 'Nov 12');
  assert.equal(messageTime(new Date(2025, 10, 12, 9).getTime(), now), 'Nov 12, 2025');
  assert.equal(messageTime(now + 5 * M, now), 'just now');
  assert.equal(messageTime(undefined, now), '');
  const rec = src('./RecursiveMessage.js');
  assert.match(rec, /<Text (pointerEvents="none" )?testID=\{'time-' \+ messageId\}[^\n]*\{messageTime\(at\)\}<\/Text>\n\s*<Pressable testID=\{'reply-' \+ messageId\}/);
  assert.match(rec, /<OutlineIcon name="corner-up-left" size=\{20\}/);
  assert.match(src('./ThreadMessage.js'), /at=\{message\.createdAt\}/);
});

test('reply thread hangs off its source on a vertical thread line, no card: replies reuse the main chat bubble and tail', () => {
  const rec = src('./RecursiveMessage.js'), tm = src('./ThreadMessage.js');
  assert.doesNotMatch(rec, /GlassPill|expo-glass-effect|opacity: 0\.[0-9]/);
  assert.match(rec, /backdrop: \{ zIndex: 5 \}/);
  assert.match(rec, /listIn: \{ gap: 12 \}/);
  assert.match(rec, /style=\{styles\.line\}/);
  assert.match(rec, /line: \{[^}]*backgroundColor: rule/);
  assert.doesNotMatch(rec + tm, /bubbleFlat|mediaFlat|backgroundColor: lift|boxShadow/);
  assert.match(tm, /testID=\{incoming \? 'tail-in' : 'tail-own'\}/);
  assert.match(src('./ComposerFooter.js'), /compact: \{ borderRadius: 20/);
});

test('one input at a time: the bottom composer hides while any reply is open; only the deepest popover has a composer', () => {
  const chat = src('./ChatScreen.js');
  assert.match(chat, /showComposer = composerOn && !replyStack\.length/);
  assert.match(chat, /composer=\{depth === replyStack\.length - 1 \? <ComposerFooter/);
});

test('continuous: the thread renders inline inside its source message, the open message keeps no meta row, with no lifted copy or hidden original', () => {
  const tm = src('./ThreadMessage.js'), chat = src('./ChatScreen.js');
  assert.match(tm, /\{thread\}\n/);
  assert.match(tm, /onReplies && !thread \? <ReplyTrigger/);
  assert.doesNotMatch(tm + src('./RecursiveMessage.js'), /\blifted\b|hidden=|reply-source/);
  assert.match(chat, /thread=\{threadFor\(item, depth\)\}/);
});



test('composer cap: input may fill the room left for the composer minus its chrome, never below one line, and no cap before measuring', () => {
  assert.equal(composerRoom(800, 176, 54), 800 - 176 - 54 - 32);
  assert.equal(composerRoom(100, 176, 54), 0);
  assert.equal(composerInputMax(538, 68), 470);
  assert.equal(composerInputMax(60, 68), 44);
  assert.equal(composerInputMax(0, 68), undefined);
  assert.equal(composerInputMax(538, 0), undefined);
  assert.match(src('./RecursiveMessage.js'), /cloneElement\(composer, \{ room: 360/);
  assert.match(src('./ChatScreen.js'), /room=\{composerRoom\(stageH, hideChrome \? insets.top : headerH, footBottom \+ 20\)\}/);
});

test('action menus never cover their source message: below, else above, else the roomier side shrunk; only a screen-filling message falls back to its trigger', () => {
  const screen = { width: 402, height: 874 }, base = { screen, top: 141, bottom: 34, width: 300 };
  for (const y of [-150, 150, 300, 450, 600, 720]) for (const ah of [60, 200, 420]) for (const h of [0, 120, 300, 560, 1400]) {
    const f = popoverFrame({ anchor: { x: 16, y, width: 370, height: ah }, height: h, ...base });
    assert.ok(f.top >= 149 && f.top <= 874 - 34 - 8 && f.left >= 8 && f.left + 300 <= 394, JSON.stringify({ y, ah, h, f }));
  }
});

test('backdrop reach: every full-width wrapper of the open root cell lets empty-space touches through to the backdrop, while the source bubble/photo still absorbs its own taps', () => {
  const rec = src('./RecursiveMessage.js'), tm = src('./ThreadMessage.js');
  // The open cell's box-none must be a prop: react-native-web ignores pointerEvents written in a style object.
  assert.match(rec, /pointerEvents=\{root != null && root === item\.id \? 'box-none' : undefined\} style=\{\[style, layer\]\}/);
  assert.doesNotMatch(rec, /zIndex: 2, pointerEvents/);
  // The anchor's inner Animated.View (#330) spans the full cell width, so it must pass empty-space touches through too.
  assert.match(rec, /<Animated\.View ref=\{innerRef\} pointerEvents="box-none" style=\{\[shift, hold\]\}>/);
  // Popover and replies list, including the list's content container, pass through at every depth (deepest level included).
  assert.match(rec, /<View pointerEvents="box-none" testID=\{'reply-popover-' \+ depth\}/);
  assert.match(rec, /<View pointerEvents="box-none" style=\{\[styles\.list, styles\.listIn\]\}>\{replies\.map\(renderMessage\)\}<\/View>/);
  // Message stacks: the open source and every reply inside the thread are box-none; messages off the open path stay inert.
  assert.match(tm, /pointerEvents=\{outside \? 'none' : thread \|\| flat \? 'box-none' : undefined\}/);
  // The open source bubble and photo are hit targets again, so tapping them does not fall through and close the thread; the photo just does not open the viewer.
  assert.doesNotMatch(tm, /pointerEvents=\{open \? 'none' : undefined\}|pointerEvents=\{pass \? 'none' : undefined\}/);
  assert.match(tm, /onPress=\{pass \? undefined : \(\) => \{ if \(uri\) onOpenPhoto\?\.\(uri\); \}\}/);
});

test('backdrop rule: inside an open thread, nothing that looks like the backdrop may claim a touch: no ScrollView (its iOS hit test returns the inner UIScrollView even with box-none), every layout wrapper passes through, and non-interactive metadata text lets taps through', () => {
  const rec = src('./RecursiveMessage.js'), tm = src('./ThreadMessage.js'), chat = src('./ChatScreen.js');
  // iOS Fabric: RCTScrollViewComponentView.betterHitTest returns _scrollView (not self) when no child is hit, so box-none on a ScrollView still swallows the touch.
  assert.doesNotMatch(rec, /<ScrollView|\bScrollView,|\bScrollView }/);
  // Every layout View in the thread components declares pointerEvents, except the list cell whose box-none is conditional (checked above).
  for (const tag of rec.match(/<(?:Animated\.)?View\b[^>]*>/g) || []) {
    if (/pointerEvents=/.test(tag) || /\.\.\.rest/.test(tag)) continue;
    assert.fail('RecursiveMessage layout wrapper without pointerEvents: ' + tag);
  }
  // Metadata row passes through; its plain text (time, speaker name) is not a target; its buttons (reply, more) keep their own taps.
  assert.match(rec, /<View pointerEvents="box-none" style=\{\[styles\.meta, style\]\}>/);
  assert.match(rec, /<Text pointerEvents="none" testID=\{'time-' \+ messageId\}/);
  assert.match(rec, /<Text pointerEvents="none" numberOfLines=\{1\} style=\{\[styles\.label, styles\.labelOn\]\}>/);
  assert.match(rec, /<Pressable testID=\{'reply-' \+ messageId\}/);
  assert.match(tm, /<Text pointerEvents="none" testID=\{`outbox-/);
  // Message stacks inside the thread: bubbles, photos and nested popovers are children; the stack itself passes through.
  assert.match(tm, /pointerEvents=\{outside \? 'none' : thread \|\| flat \? 'box-none' : undefined\}/);
  // The backdrop is the list footer under the open cell and closes the thread on press.
  assert.match(chat, /ListFooterComponent=\{replyStack\.length \? <ReplyBackdrop onClose=\{\(\) => closeReplies\(\)\} \/> : null\}/);
  assert.match(rec, /<Pressable testID="reply-backdrop" accessibilityLabel="Close replies" onPress=\{onClose\}/);
});
