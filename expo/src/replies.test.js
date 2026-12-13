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

test('popover anchors to its trigger: below, flips above near the keyboard, clamps on screen', () => {
  const screen = { width: 402, height: 874 }, anchor = { x: 300, y: 300, width: 80, height: 20 };
  const below = popoverFrame({ anchor, width: 300, height: 200, screen, top: 62, bottom: 34 });
  assert.equal(below.placement, 'below');
  assert.equal(below.top, 326);
  assert.equal(below.left, 402 - 8 - 300);
  const above = popoverFrame({ anchor: { ...anchor, y: 600 }, width: 240, height: 200, screen, keyboard: 336, top: 62 });
  assert.equal(above.placement, 'above');
  assert.equal(above.top, 600 - 6 - 200);
  const tall = popoverFrame({ anchor: { ...anchor, x: 0 }, width: 240, height: 2000, screen, keyboard: 336, top: 62 });
  assert.equal(tall.placement, 'clamped');
  assert.equal(tall.left, 8);
  assert.ok(tall.top >= 70 && tall.top + tall.maxHeight <= 874 - 336 - 8);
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
