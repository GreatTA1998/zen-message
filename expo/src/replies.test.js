import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { composerInputMax, composerRoom, countReplies, isRoot, messageTime, popoverFrame, repliesByParent, replyLabel, replyPreviewText } from './replies.js';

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

test('countReplies counts all nested descendants with cycle protection', () => {
  const map = repliesByParent(thread);
  assert.equal(countReplies('a', map), 3);
  assert.equal(countReplies('r1', map), 1);
  assert.equal(countReplies('b', map), 0);
  const cyclic = new Map([['x', [{ id: 'y' }]], ['y', [{ id: 'x' }]]]);
  assert.equal(countReplies('x', cyclic), 1);
});

test('replyPreviewText formats concise 1-line previews for text, photo, and drawing messages', () => {
  assert.equal(replyPreviewText({ body: '  Hello\n  world  ' }), 'Hello world');
  assert.equal(replyPreviewText({ body: '', photo: 'x.jpg' }), 'a photo');
  assert.equal(replyPreviewText({ body: '', sticker: 's.png' }), 'a drawing');
  assert.equal(replyPreviewText({}), 'message');
});

test('arbitrary depth inline threads: open by default, thin vertical guide line, no depth cap, no popover/backdrop', () => {
  const rec = src('./RecursiveMessage.js'), chat = src('./ChatScreen.js'), tm = src('./ThreadMessage.js');
  assert.doesNotMatch(src('./replies.js') + rec + chat, /MAX_DEPTH|maxDepth/);
  assert.doesNotMatch(rec + chat, /ReplyBackdrop|ReplyCell|OpenRoot|ReplyPopover|useThreadAnchor/);
  assert.match(rec, /export function useCollapsedThreads\(/);
  assert.match(rec, /export function InlineReplies\(/);
  assert.match(rec, /width: 1\.5/);
  assert.match(chat, /hasKids && !collapsed \? <InlineReplies depth=\{depth\} replies=\{kids\}/);
  assert.match(tm, /bubbleFlat: \{ alignSelf: 'flex-start', marginTop: 0, marginBottom: 0 \}/);
});

test('tap-to-collapse and collapsed pill alignment: single tap toggles sub-messages; pill aligns under parent bubble', () => {
  const tm = src('./ThreadMessage.js'), chat = src('./ChatScreen.js'), rec = src('./RecursiveMessage.js');
  assert.match(chat, /onToggleCollapse=\{hasKids \? \(\) => onToggleThread\(item\.id, depth === 0 \? item\.id : ancestors\[0\]\) : undefined\}/);
  assert.match(tm, /onPress=\{onToggleCollapse \? handleTap : undefined\}/);
  assert.match(tm, /if \(web && e\?\.target\?\.closest\?\.\('a'\)\) return;/);
  assert.match(tm, /style=\{\{ alignSelf: incoming \|\| flat \? 'flex-start' : 'flex-end' \}\}/);
  assert.match(rec, /<Pressable testID=\{'reply-' \+ messageId\}/);
});

test('single bottom composer with Replying to bar: long-press Reply sets replyingTo, send clears it and un-collapses parent', () => {
  const chat = src('./ChatScreen.js'), cf = src('./ComposerFooter.js');
  assert.match(chat, /onReply=\{\(\) => \{ const \{ id \} = msgMenu; setMsgMenu\(null\); setReplyingTo\(id\); \}\}/);
  assert.match(chat, /if \(parentId\) \{ expandThread\(parentId\); setReplyingTo\(null\); \}/);
  assert.match(chat, /replyTo=\{replyBar\} onCancelReply=\{\(\) => setReplyingTo\(null\)\}/);
  assert.match(cf, /testID="replying-to-bar"/);
  assert.match(cf, /testID="replying-to-cancel"/);
  assert.match(cf, /numberOfLines=\{1\} ellipsizeMode="tail"/);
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

test('keyboard header collapse and composer room remain intact', () => {
  const chat = src('./ChatScreen.js');
  assert.match(chat, /lifted = keyboardInset > 0,/);
  assert.match(chat, /hideChrome = Platform\.OS !== 'web' && lifted && panel === 'chat', stripPad = hideChrome \? 0 : headerH/);
  assert.match(chat, /useDerivedValue\(\(\) => withTiming\(hideChrome \? 1 : 0, kbTiming\)/);
  assert.match(chat, /translateY: -headerH \* chrome\.value/);
  assert.match(chat, /paddingBottom: stripPad \+ 22/);
  assert.match(chat, /composerRoom\(stageH, hideChrome \? insets\.top : headerH/);
  assert.doesNotMatch(chat, /useEffect\([^\n]*hideChrome|hideChrome[^\n]*closeMenus/);
  assert.doesNotMatch(chat, /setNativeProps/);
  assert.match(chat, /footBottom = composerFootBottom/);
  assert.match(chat, /paddingBottom: kbShift\.value/);
});

test('composer input cap: follows room minus chrome, floor 44px', () => {
  assert.equal(composerInputMax(300, 60), 240);
  assert.equal(composerInputMax(80, 60), 44);
  assert.equal(composerInputMax(0, 60), undefined);
  assert.equal(composerRoom(800, 140, 20), 608);
});

test('messageTime: relative under 30d, calendar date from 30d on', () => {
  const now = new Date(2026, 11, 21, 12, 0).getTime();
  assert.equal(messageTime(now - 5000, now), 'just now');
  assert.equal(messageTime(now - 5 * 60 * 1000, now), '5m ago');
  assert.equal(messageTime(now - 3 * 3600 * 1000, now), '3h ago');
  assert.equal(messageTime(now - 2 * 86400 * 1000, now), '2d ago');
  assert.equal(messageTime(now - 14 * 86400 * 1000, now), '2w ago');
  assert.equal(messageTime(new Date(2026, 10, 12).getTime(), now), 'Nov 12');
  assert.equal(messageTime(new Date(2025, 10, 12).getTime(), now), 'Nov 12, 2025');
});
