import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { readFileSync } from 'node:fs';

const mem = new Map();
await mock.module('@react-native-async-storage/async-storage', {
  defaultExport: {
    getItem: async (key) => (mem.has(key) ? mem.get(key) : null),
    setItem: async (key, value) => { mem.set(key, value); },
    removeItem: async (key) => { mem.delete(key); },
    getAllKeys: async () => [...mem.keys()],
    multiRemove: async (keys) => { for (const k of keys) mem.delete(k); },
  },
});
const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('main, reply A and reply B drafts are independent; empty prunes; teardown clears all', async () => {
  const { loadDraft, saveDraft, clearDrafts } = await import('./session.js');
  await saveDraft('main text', true);
  await saveDraft('reply A');
  assert.equal(await loadDraft(), 'reply A', 'no scope still means the main draft');
  await saveDraft('main text', true);
  await saveDraft('draft for A', 'msgA');
  await saveDraft('draft for B', 'msgB');
  assert.deepEqual([await loadDraft(true), await loadDraft('msgA'), await loadDraft('msgB'), await loadDraft('msgC')], ['main text', 'draft for A', 'draft for B', '']);
  await saveDraft('', 'msgA'); // sending from A
  assert.equal(mem.has('zen-message.draft.msgA'), false, 'empty draft is removed');
  assert.deepEqual([await loadDraft(true), await loadDraft('msgB')], ['main text', 'draft for B']);
  mem.set('zen-message.picked-contact', 'XY');
  await clearDrafts();
  assert.deepEqual([...mem.keys()], ['zen-message.picked-contact']);
});

test('reply composers persist under the replied-to message id', () => {
  assert.match(src('./ChatScreen.js'), /reply-composer-' \+ \(replyStack\.length - 1\)\} autoFocus compact persistDraft=\{replyStack\[replyStack\.length - 1\]\}/);
  assert.match(src('./ComposerFooter.js'), /loadDraft\(persistDraft\)/);
  assert.match(src('./ComposerFooter.js'), /saveDraft\(v, persistDraft\)/);
});

test('main drafts are per contact (and per group); old shared draft moves to the first contact opened', async () => {
  const { loadDraft, saveDraft, clearDrafts } = await import('./session.js');
  mem.clear();
  mem.set('zen-message.draft', 'old shared');
  assert.equal(await loadDraft('c.SIMB'), 'old shared');
  assert.equal(mem.has('zen-message.draft'), false, 'old key removed after the move');
  assert.equal(await loadDraft('c.SIMC'), '');
  await saveDraft('for C', 'c.SIMC');
  await saveDraft('for group', 'c.G1000');
  await saveDraft('reply', 'SIMB');
  assert.deepEqual([await loadDraft('c.SIMB'), await loadDraft('c.SIMC'), await loadDraft('c.G1000'), await loadDraft('SIMB')], ['old shared', 'for C', 'for group', 'reply']);
  await saveDraft('', 'c.SIMB'); // sending in SimB
  assert.deepEqual([await loadDraft('c.SIMB'), await loadDraft('c.SIMC'), await loadDraft('c.G1000')], ['', 'for C', 'for group']);
  await clearDrafts();
  assert.equal(mem.size, 0);
  assert.match(src('./ChatScreen.js'), /testID="composer" persistDraft=\{"c\." \+ selectedContactId\}/);
});

test('message cache round-trips per account and logout clears it', async () => {
  const { loadCache, saveCache, clearDrafts, setCacheUid } = await import('./session.js');
  mem.clear();
  setCacheUid('u1');
  assert.equal(await loadCache('inbox.u1'), null);
  saveCache('inbox.u1', { user: { id: 'u1' } });
  saveCache('inbox.u1', { user: { id: 'u1' }, n: 2 }); // debounced: last write wins
  await new Promise((r) => setTimeout(r, 450));
  assert.deepEqual(await loadCache('inbox.u1'), { user: { id: 'u1' }, n: 2 });
  mem.set('zen-message.cache.thread.u1/x', '{bad json');
  assert.equal(await loadCache('thread.u1/x'), null, 'a corrupt copy reads as nothing');
  saveCache('inbox.u1', { user: { id: 'u1' }, n: 3 }); // still pending at logout
  saveCache('thread.u2/x', [{ id: 'm' }]); // not the signed-in account
  setCacheUid(null);
  await clearDrafts();
  saveCache('thread.u1/x', [{ id: 'late' }]); // a page that lands after logout
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(mem.size, 0, 'nothing comes back after logout');
});
