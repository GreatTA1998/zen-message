import assert from 'node:assert/strict';
import test from 'node:test';
import { deletedIds, liveCount, mergeThread, patchThread } from './thread.js';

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
