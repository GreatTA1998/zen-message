import assert from 'node:assert/strict';
import test from 'node:test';
import { applySnapshot, deletedIds, liveCount, mergeThread, patchThread, savedPage } from './thread.js';

test('R38 merge keeps one row per id when a live page and an older page overlap', () => {
  const live = [
    { id: 'm3', createdAt: 30, body: 'new' },
    { id: 'm2', createdAt: 20, body: 'mid' },
  ];
  const older = [
    { id: 'm2', createdAt: 20, body: 'mid' },
    { id: 'm1', createdAt: 10, body: 'old' },
  ];
  const merged = mergeThread(mergeThread([], live), older);
  assert.deepEqual(merged.map((m) => m.id), ['m1', 'm2', 'm3']);
  assert.equal(merged.filter((m) => m.id === 'm2').length, 1);
});

test('R38 a later live snapshot updates a row and does not drop older ids', () => {
  const shown = mergeThread([], [
    { id: 'a', createdAt: 1, body: 'a' },
    { id: 'b', createdAt: 2, body: 'b' },
  ]);
  const next = mergeThread(shown, [{ id: 'b', createdAt: 2, body: 'b2' }, { id: 'c', createdAt: 3, body: 'c' }]);
  assert.deepEqual(next.map((m) => m.body), ['a', 'b2', 'c']);
});

const change = (type, id, createdAt) => ({ type, doc: { id, data: () => ({ createdAt }) } });

test('a deleted doc leaves the thread; a doc merely pushed out of a full window does not', () => {
  const full = Array.from({ length: 10 }, (_, i) => ({ id: 'm' + (20 - i), createdAt: 20 - i })); // newest first, oldest = 11
  assert.deepEqual(deletedIds([change('removed', 'm5', 5)], full), [], 'older than the whole window: pushed out by a newer message');
  assert.deepEqual(deletedIds([change('removed', 'm15', 15)], full), ['m15'], 'inside the window: deleted (an older doc slid in)');
  assert.deepEqual(deletedIds([change('removed', 'm5', 5)], full.slice(0, 4)), ['m5'], 'window not full: any removal is a delete');
  assert.deepEqual(deletedIds([change('added', 'm9', 9), change('modified', 'm12', 12)], full), []);
});

test('the live listener covers every loaded message, not only the newest page', () => {
  assert.equal(liveCount(0), 10);
  assert.equal(liveCount(6), 10);
  assert.equal(liveCount(20), 20);
  assert.equal(liveCount(35), 35);
});

test('the sender sees its own edit or delete at once', () => {
  const list = [{ id: 'a', body: 'old' }, { id: 'b', body: 'b' }];
  assert.deepEqual(patchThread(list, 'a', { body: 'new' }), [{ id: 'a', body: 'new' }, { id: 'b', body: 'b' }]);
  assert.deepEqual(patchThread(list, 'a', null), [{ id: 'b', body: 'b' }]);
});

const msg = (n) => ({ id: 'm' + n, createdAt: n, body: String(n) });
const page = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => msg(to - i)); // newest first, like the query
const ids = (s) => s.messages.map((m) => m.id);
const saved = (rows) => ({ messages: rows, cursor: null, more: false, paged: false });

test('cache: a partial local hit before anything is shown is ignored; with a saved page it merges', () => {
  assert.equal(applySnapshot(undefined, [msg(5)], { cached: true }), null);
  const s = applySnapshot(saved([msg(3), msg(4)]), [msg(5)], { cached: true, cursor: 'doc5' });
  assert.deepEqual(ids(s), ['m3', 'm4', 'm5']);
  assert.equal(s.cursor, null, 'a cache answer never sets the paging cursor');
});

test('cache: the first server answer drops saved rows deleted while away and keeps older ones', () => {
  const cur = saved([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(msg).filter((m) => m.id !== 'm7'));
  const server = page(3, 12).filter((m) => m.id !== 'm9'); // m9 deleted remotely, window now reaches m2
  server.push(msg(2));
  const s = applySnapshot(cur, server, { fresh: true, cursor: 'doc2' });
  assert.ok(!ids(s).includes('m9'));
  assert.ok(ids(s).includes('m1'), 'older than the window stays');
  assert.equal(s.cursor, 'doc2');
  assert.equal(s.more, true);
});

test('cache: a short server window is the whole chat, so saved rows outside it go', () => {
  const s = applySnapshot(saved([msg(1), msg(2), msg(3)]), [msg(3), msg(1)], { fresh: true, cursor: 'doc1' });
  assert.deepEqual(ids(s), ['m1', 'm3']);
  assert.equal(s.more, false);
});

test('cache: a full server window sharing nothing with the saved page starts over (no hole)', () => {
  const s = applySnapshot(saved([msg(1), msg(2)]), page(21, 30), { fresh: true, cursor: 'doc21' });
  assert.deepEqual(ids(s), page(21, 30).reverse().map((m) => m.id));
});

test('cache: later live answers only merge and honor deletions', () => {
  const s0 = applySnapshot(saved([msg(1), msg(2)]), [msg(2), msg(1)], { fresh: true, cursor: 'doc1' });
  const s1 = applySnapshot(s0, [msg(3), msg(2)], { gone: ['m1'], cursor: 'doc2' });
  assert.deepEqual(ids(s1), ['m2', 'm3']);
  assert.equal(s1.cursor, 'doc1', 'the paging cursor is set once');
});

test('cache: offline sends (pending local writes) show from a cache answer', () => {
  const s = applySnapshot(saved(page(1, 10).reverse()), [msg(11), ...page(2, 10)], { cached: true });
  assert.equal(ids(s).at(-1), 'm11');
});

test('cache: the saved page is the newest ten confirmed rows without server timestamps', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ ...msg(i + 1), sentAt: { seconds: 1 } }));
  const out = savedPage([...rows, { ...msg(13), local: true }]);
  assert.equal(out.length, 10);
  assert.equal(out[0].id, 'm3');
  assert.ok(out.every((m) => !('sentAt' in m)));
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out);
});
