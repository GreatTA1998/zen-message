import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { composerInputMax, composerRoom, isRoot, liftShift, messageTime, popoverFrame, repliesByParent, replyFrame, replyLabel, replyWidth, REPLY_MIN_WIDTH } from './replies.js';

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

test('arbitrary depth: width = root row (≤ 480) − 15 per level, a quarter of the old 60 step, with a legible floor, no depth cap', () => {
  assert.deepEqual([0, 1, 2].map((d) => replyWidth(d, 342)), [327, 312, 297]);
  assert.equal(replyWidth(0, 1188), 465);
  assert.equal(replyWidth(40, 342), REPLY_MIN_WIDTH);
  assert.ok(REPLY_MIN_WIDTH >= 200);
  assert.doesNotMatch(src('./replies.js') + src('./RecursiveMessage.js') + src('./ChatScreen.js'), /MAX_DEPTH|maxDepth/);
});

test('action menus (⋯, contact): anchored below their trigger, or above near the bottom, clamped on screen', () => {
  const screen = { width: 402, height: 874 }, anchor = { x: 300, y: 300, width: 80, height: 20 }, base = { screen, top: 62, bottom: 34 };
  const below = popoverFrame({ anchor, width: 300, height: 200, ...base });
  assert.deepEqual([below.placement, below.top, below.left], ['below', 326, 402 - 8 - 300]);
  const top = popoverFrame({ anchor: { ...anchor, y: 80 }, width: 240, height: 200, ...base });
  assert.equal(top.top, 106);
  const bottom = popoverFrame({ anchor: { ...anchor, y: 780 }, width: 240, height: 200, ...base });
  assert.deepEqual([bottom.placement, bottom.top], ['above', 780 - 6 - 200]);
  const tall = popoverFrame({ anchor: { ...anchor, x: 0 }, width: 240, height: 2000, ...base });
  assert.deepEqual([tall.placement, tall.left, tall.top, tall.maxHeight], ['below', 8, 326, 874 - 34 - 8 - 326]);
  assert.ok(tall.top + tall.maxHeight <= 874 - 34 - 8);
});

test('action menus: the keyboard only shrinks the room below; it never moves a menu over its message', () => {
  const screen = { width: 402, height: 874 }, anchor = { x: 100, y: 300, width: 80, height: 20 }, base = { screen, top: 62, bottom: 34, width: 300, height: 200 };
  const kb = 291, keyTop = 874 - kb - 34;
  const clear = popoverFrame({ anchor, keyboard: kb, ...base });
  assert.equal(clear.top, 326);
  const low = { ...anchor, y: 500 };
  const rest = popoverFrame({ anchor: low, ...base }), shown = popoverFrame({ anchor: low, keyboard: kb, ...base });
  assert.equal(rest.top, 526);
  assert.deepEqual([shown.placement, shown.top], ['above', 500 - 6 - 200]);
  const huge = popoverFrame({ anchor: low, keyboard: kb, ...base, height: 2000 });
  assert.ok(huge.top >= 70 && huge.top + huge.maxHeight <= keyTop - 8);
});

test('reply popovers freeze the thread: no header collapse, no keyboard resize, no autofocus; root typing keeps the fullscreen keyboard layout', () => {
  const chat = src('./ChatScreen.js'), rec = src('./RecursiveMessage.js');
  assert.match(chat, /frozen = replyStack\.length > 0 \|\| \(kbHeld\.current && keyboardInset > 0\), lifted = keyboardInset > 0 && !frozen/);
  assert.match(chat, /hideChrome = Platform\.OS !== 'web' && lifted && panel === 'chat'/);
  assert.match(chat, /footBottom = lifted \|\| !insets\.bottom/);
  assert.match(chat, /paddingBottom: freeze\.value \? 0 : keyboardEased\.value/);
  assert.match(chat, /useReplyStack\(\{ minY: layerAt\.y \+ headerH \+ 8, limitY: win\.height - insets\.bottom - keyboardInset - 8, keyboard: keyboardInset \}\)/);
  assert.doesNotMatch(chat + src('./ComposerFooter.js'), /autoFocus/);
  // The only programmatic scroll is the reply lift in useReplyStack (deliberate); ChatScreen itself never scrolls the thread.
  assert.doesNotMatch(chat, /scrollToEnd|scrollToOffset|scrollToIndex/);
  assert.doesNotMatch(src('./useReplyStack.js'), /scrollToEnd|scrollToIndex/);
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

test('reply popover is an opaque elevated card: lift fill, hairline + drop shadow (no border), no glass bleed, rows and composer share one inner width', () => {
  const rec = src('./RecursiveMessage.js'), tm = src('./ThreadMessage.js');
  assert.doesNotMatch(rec, /GlassPill|expo-glass-effect|opacity: 0\.[0-9]/);
  assert.match(rec, /popover: \{[^}]*backgroundColor: lift[^}]*boxShadow/);
  assert.match(rec, /listIn: \{ gap: 12 \}/);
  assert.match(rec, /popover: \{ position: 'absolute', padding: 8/);
  assert.match(tm, /bubbleFlat: \{ alignSelf: 'stretch', maxWidth: '100%'/);
  assert.match(tm, /mediaFlat: \{ alignSelf: 'stretch', width: '100%'/);
  assert.match(src('./ChatScreen.js'), /flat=\{depth > 0\}/);
  assert.match(src('./ComposerFooter.js'), /compact: \{ borderRadius: 20/);
});

test('one input at a time: the bottom composer hides while any reply is open; only the deepest popover has a composer', () => {
  const chat = src('./ChatScreen.js');
  assert.match(chat, /showComposer = composerOn && !replyStack\.length/);
  assert.match(chat, /composer=\{depth === replyStack\.length - 1 \? <ComposerFooter/);
});

test('lift: the thread scrolls just enough that the source is fully visible with the popover strictly below it', () => {
  const band = { minY: 149, limitY: 866 }, shown = (height) => Math.min(height, Math.round(717 * 0.4));
  assert.equal(liftShift({ y: 300, height: 80, h: 200, ...band }), 0);
  assert.equal(liftShift({ y: 600, height: 80, h: 300, ...band }), 600 + 80 + 6 + 300 - 866);
  assert.equal(liftShift({ y: 100, height: 80, h: 100, ...band }), 100 - 149);
  assert.equal(liftShift({ y: 630, height: 89, h: 647, ...band }), 630 - 149, 'a short source stays whole; the popover scrolls instead');
  for (const y of [-400, 0, 200, 500, 800, 1200]) for (const height of [40, 89, 300, 700, 1500]) for (const h of [80, 300, 647, 900]) {
    const lifted = y - liftShift({ y, height, h, ...band }), f = replyFrame({ anchor: { x: 16, y: lifted, width: 342, height }, width: 312, incoming: true, screenWidth: 402, limitY: 866 }), ctx = JSON.stringify({ y, height, h, lifted, f });
    assert.ok(f.top >= lifted + height, 'strictly below ' + ctx);
    assert.ok(lifted + height - shown(height) >= 149 - 0.5, 'source (or its bottom part) visible ' + ctx);
    assert.ok(f.maxHeight >= Math.min(h, 717 - shown(height) - 6) - 0.5, 'popover room ' + ctx);
  }
});

test('reply frame: on the source side, clamped across the screen', () => {
  const a = { x: 44, y: 300, width: 342, height: 80 };
  assert.deepEqual(replyFrame({ anchor: a, width: 312, incoming: false, screenWidth: 402, limitY: 832 }), { top: 386, left: 74, maxHeight: 446 });
  assert.equal(replyFrame({ anchor: { ...a, x: 16 }, width: 312, incoming: true, screenWidth: 402, limitY: 832 }).left, 16);
  assert.equal(replyFrame({ anchor: { ...a, x: 300 }, width: 312, incoming: true, screenWidth: 402, limitY: 832 }).left, 402 - 8 - 312);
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

test('action menus never cover their source message: below, else above, else the roomier side shrunk; only a screen-filling message falls back to its trigger', () => {
  const screen = { width: 402, height: 874 }, base = { screen, top: 141, bottom: 34, width: 300, floor: 120 };
  const clear = (f, a, h) => { const b = Math.min(h, f.maxHeight); return f.top + b <= a.y || f.top >= a.y + a.height; };
  for (const y of [-150, 150, 300, 450, 600, 720]) for (const ah of [60, 200, 420]) for (const h of [0, 120, 300, 560, 1400]) {
    const a = { x: 16, y, width: 370, height: ah, tx: 90, tw: 70, ty: y + ah - 25, th: 25 }, f = popoverFrame({ anchor: a, height: h, ...base });
    const visTop = Math.max(a.y, 149), visBottom = Math.min(a.y + ah, 874 - 120 - 8);
    if (h > 0 && visBottom > visTop && Math.max(visTop - 149, 874 - 120 - 8 - visBottom) >= 96 + 6) assert.ok(clear(f, a, h), JSON.stringify({ y, ah, h, f }));
    assert.ok(f.top >= 149 && f.top + Math.min(h, f.maxHeight) <= 874 - 120 - 8 + 0.01 && f.left >= 8 && f.left + 300 <= 394, JSON.stringify({ y, ah, h, f }));
  }
  const own = popoverFrame({ anchor: { x: 16, y: 300, width: 370, height: 80, tx: 300, tw: 60 }, height: 150, ...base });
  assert.deepEqual([own.left, popoverFrame({ anchor: { x: 16, y: 300, width: 370, height: 80, tx: 150, tw: 60 }, height: 150, ...base }).left], [402 - 8 - 300, 180 - 150]);
});
