import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeThread } from './thread.js';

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
