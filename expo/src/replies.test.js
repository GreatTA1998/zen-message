import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isRoot, popoverFrame, repliesByParent, replyLabel, replyWidth, REPLY_MIN_WIDTH } from './replies.js';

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
