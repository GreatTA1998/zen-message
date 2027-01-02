import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { prefPatch, reconcilePref, remotePref } from './contactPrefsSync.js';

test('migration: remote field absent uploads a saved local order once, and keeps it on screen', () => {
  assert.deepEqual(reconcilePref('order', { value: ['B', 'A'], at: 0 }, { exists: false }), { value: ['B', 'A'], at: 0, write: true });
  assert.deepEqual(reconcilePref('archived', { value: { A: 5 }, at: 0 }, { exists: false }), { value: { A: 5 }, at: 0, write: true });
});

test('migration: nothing saved anywhere writes nothing', () => {
  assert.deepEqual(reconcilePref('order', { value: [], at: 0 }, { exists: false }), { value: [], at: 0, write: false });
  assert.deepEqual(reconcilePref('archived', { value: {}, at: 0 }, { exists: false }), { value: {}, at: 0, write: false });
});

test('merge: a pre-sync local copy adopts the synced account copy (first device to sync wins)', () => {
  const remote = remotePref('order', { order: ['C', 'A'], orderAt: 1000 });
  assert.deepEqual(reconcilePref('order', { value: ['A', 'C'], at: 0 }, remote), { value: ['C', 'A'], at: 1000, write: false });
});

test('merge: newer timestamp wins, ties go to remote', () => {
  const remote = remotePref('order', { order: ['C', 'A'], orderAt: 1000 });
  assert.deepEqual(reconcilePref('order', { value: ['A', 'C'], at: 2000 }, remote), { value: ['A', 'C'], at: 2000, write: true });
  assert.deepEqual(reconcilePref('order', { value: ['A', 'C'], at: 1000 }, remote), { value: ['C', 'A'], at: 1000, write: false });
  assert.deepEqual(reconcilePref('order', { value: ['A', 'C'], at: 500 }, remote), { value: ['C', 'A'], at: 1000, write: false });
});

test('merge: a newer local copy equal to remote does not rewrite it', () => {
  const remote = remotePref('archived', { archived: { A: 7 }, archivedAt: 1000 });
  assert.equal(reconcilePref('archived', { value: { A: 7 }, at: 1000 }, remote).write, false);
});

test('a local edit still being written is not overwritten by an older snapshot', () => {
  const remote = remotePref('order', { order: ['C'], orderAt: 9000 });
  assert.deepEqual(reconcilePref('order', { value: ['A'], at: 10 }, remote, true), { value: ['A'], at: 10, write: false });
  assert.deepEqual(reconcilePref('order', { value: ['A'], at: 10 }, null), { value: ['A'], at: 10, write: false });
});

test('order and archived are read independently from the doc', () => {
  assert.deepEqual(remotePref('archived', { order: ['A'], orderAt: 1 }), { exists: false });
  assert.deepEqual(remotePref('order', undefined), { exists: false });
  assert.deepEqual(prefPatch('order', ['b', 'B', 'a'], 42), { order: ['B', 'A'], orderAt: 42 });
  assert.deepEqual(prefPatch('archived', { a: 3, bad: -1 }, 9), { archived: { A: 3 }, archivedAt: 9 });
});

test('ChatScreen edits go through the synced prefs hook', () => {
  const screen = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
  assert.match(screen, /useContactPrefs\(inbox\?\.user\?\.id \?\? ''\)/);
  assert.match(screen, /onReorder=\{reorderContacts\}/);
  assert.doesNotMatch(screen, /saveContactOrder|saveArchivedContacts/);
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  assert.match(rules, /match \/zenContactPrefs\/\{id\}/);
});
