import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { composerInputMax, composerRoom, isRoot, messageTime, popoverFrame, repliesByParent, replyLabel, replyWidth, REPLY_MIN_WIDTH } from './replies.js';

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

test('arbitrary depth: width = 300 − depth × 60 with a legible floor, no depth cap', () => {
  assert.deepEqual([0, 1].map(replyWidth), [300, 240]);
  assert.equal(replyWidth(2), REPLY_MIN_WIDTH);
  assert.equal(replyWidth(40), REPLY_MIN_WIDTH);
  assert.ok(REPLY_MIN_WIDTH >= 200);
  assert.doesNotMatch(src('./replies.js') + src('./RecursiveMessage.js') + src('./ChatScreen.js'), /MAX_DEPTH|maxDepth/);
});

test('popover anchors to its trigger (below, or above near the bottom) and clamps on screen', () => {
  const screen = { width: 402, height: 874 }, anchor = { x: 300, y: 300, width: 80, height: 20 }, base = { screen, top: 62, bottom: 34 };
  const below = popoverFrame({ anchor, width: 300, height: 200, ...base });
  assert.deepEqual([below.placement, below.top, below.left, below.nudged], ['below', 326, 402 - 8 - 300, false]);
  const top = popoverFrame({ anchor: { ...anchor, y: 80 }, width: 240, height: 200, ...base });
  assert.equal(top.top, 106);
  const bottom = popoverFrame({ anchor: { ...anchor, y: 780 }, width: 240, height: 200, ...base });
  assert.deepEqual([bottom.placement, bottom.top], ['above', 780 - 6 - 200]);
  const tall = popoverFrame({ anchor: { ...anchor, x: 0 }, width: 240, height: 2000, ...base });
  assert.deepEqual([tall.placement, tall.left, tall.top], ['clamped', 8, 70]);
  assert.ok(tall.top + tall.maxHeight <= 874 - 34 - 8);
});

test('the keyboard only nudges a popover up by what it covers; it never re-places or pins it', () => {
  const screen = { width: 402, height: 874 }, anchor = { x: 100, y: 300, width: 80, height: 20 }, base = { screen, top: 62, bottom: 34, width: 300, height: 200 };
  const kb = 291, keyTop = 874 - kb - 34;
  const clear = popoverFrame({ anchor, keyboard: kb, ...base });
  assert.deepEqual([clear.top, clear.nudged], [326, false]);
  const low = { ...anchor, y: 500 };
  const rest = popoverFrame({ anchor: low, ...base }), shown = popoverFrame({ anchor: low, keyboard: kb, ...base });
  assert.equal(rest.top, 526);
  assert.equal(shown.placement, rest.placement);
  assert.equal(shown.nudged, true);
  assert.equal(shown.top, keyTop - 8 - 200);
  assert.equal(shown.top + 200 + 8, keyTop);
  const huge = popoverFrame({ anchor: low, keyboard: kb, ...base, height: 2000 });
  assert.ok(huge.top >= 70 && huge.top + huge.maxHeight <= keyTop - 8);
});

test('reply popovers freeze the thread: no header collapse, no keyboard resize, no autofocus; root typing keeps the fullscreen keyboard layout', () => {
  const chat = src('./ChatScreen.js'), rec = src('./RecursiveMessage.js');
  assert.match(chat, /frozen = replyStack\.length > 0 \|\| \(kbHeld\.current && keyboardInset > 0\), lifted = keyboardInset > 0 && !frozen/);
  assert.match(chat, /hideChrome = Platform\.OS !== 'web' && lifted && panel === 'chat'/);
  assert.match(chat, /footBottom = lifted \|\| !insets\.bottom/);
  assert.match(chat, /paddingBottom: freeze\.value \? 0 : keyboardEased\.value/);
  assert.match(chat, /keyboard=\{keyboardInset\}/);
  assert.doesNotMatch(chat + src('./ComposerFooter.js'), /autoFocus/);
  assert.doesNotMatch(chat, /scrollToEnd|scrollToOffset|scrollToIndex/);
  assert.match(rec, /Keyboard\.isVisible\(\)[^\n]*keyboardDidHide[^\n]*Keyboard\.dismiss\(\)/);
});

test('replies reuse the same view and composer at every depth and persist parentId', () => {
  const chat = src('./ChatScreen.js');
  assert.match(chat, /renderItem=\{\(\{ item \}\) => renderMessage\(item, 0\)\}/);
  assert.match(chat, /renderMessage=\{\(m\) => renderMessage\(m, depth \+ 1\)\}/);
  assert.match(chat, /<ComposerFooter testID=\{'reply-composer-' \+ depth\} compact[^\n]*onSend=\{\(p\) => send\(p, level\.id\)\}/);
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
  assert.match(rec, /<Text testID=\{'time-' \+ messageId\}[^\n]*\{messageTime\(at\)\}<\/Text>\n\s*<Pressable ref=\{ref\}/);
  assert.match(rec, /<MaterialIcons name="reply" size=\{16\}/);
  assert.match(src('./ThreadMessage.js'), /at=\{message\.createdAt\}/);
});

test('reply popover is an opaque card (actions.life PopoverMenu): no glass bleed, rows and composer share one inner width', () => {
  const rec = src('./RecursiveMessage.js'), tm = src('./ThreadMessage.js');
  assert.doesNotMatch(rec, /GlassPill|expo-glass-effect|opacity: 0\.[0-9]/);
  assert.match(rec, /popover: \{[^}]*backgroundColor: paper[^}]*boxShadow/);
  assert.match(rec, /listIn: \{ gap: 12 \}/);
  assert.match(rec, /popover: \{ position: 'absolute', padding: 8/);
  assert.match(tm, /bubbleFlat: \{ alignSelf: 'stretch', maxWidth: '100%'/);
  assert.match(tm, /mediaFlat: \{ alignSelf: 'stretch', width: '100%'/);
  assert.match(src('./ChatScreen.js'), /flat=\{depth > 0\}/);
  assert.match(src('./ComposerFooter.js'), /compact: \{ borderRadius: 20/);
});

test('the root composer stays clear of a resting popover; the keyboard still wins when it is up', () => {
  const screen = { width: 402, height: 874 }, base = { screen, top: 62, bottom: 34, width: 300, height: 150, floor: 130 };
  const near = popoverFrame({ anchor: { x: 300, y: 650, width: 80, height: 20 }, ...base });
  assert.equal(near.placement, 'above');
  assert.ok(near.top + 150 <= 874 - 130 - 8);
  const open = popoverFrame({ anchor: { x: 300, y: 500, width: 80, height: 20 }, ...base });
  assert.deepEqual([open.placement, open.top], ['below', 526]);
  assert.match(src('./ChatScreen.js'), /top=\{hideChrome \? insets\.top : layerAt\.y \+ headerH\} floor=\{showComposer \? composerH \+ footBottom : 0\}/);
});

test('composer cap: input may fill the room left for the composer minus its chrome, never below one line, and no cap before measuring', () => {
  assert.equal(composerRoom(800, 176, 54), 800 - 176 - 54 - 32);
  assert.equal(composerRoom(100, 176, 54), 0);
  assert.equal(composerInputMax(538, 68), 470);
  assert.equal(composerInputMax(60, 68), 44);
  assert.equal(composerInputMax(0, 68), undefined);
  assert.equal(composerInputMax(538, 0), undefined);
  assert.match(src('./RecursiveMessage.js'), /cloneElement\(composer, \{ room: f\.maxHeight - 16/);
  assert.match(src('./ChatScreen.js'), /room=\{composerRoom\(stageH, hideChrome \? insets\.top : headerH, footBottom \+ 20\)\}/);
});
