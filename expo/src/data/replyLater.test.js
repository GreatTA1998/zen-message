import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

let store, updates;
const realFirebase = await import('./firebase.js');
await mock.module('firebase/firestore', { namedExports: {
  ...(await import('firebase/firestore')),
  ...realFirebase,
  doc: (_d, ...p) => ({ path: p.join('/') }),
  getDoc: async ({ path }) => ({ exists: () => path in store, data: () => store[path] }),
  getDocs: async () => ({ docs: [{ data: () => ({ createdAt: 2000 }) }] }),
  latestInboundQuery: () => null,
  updateDoc: async ({ path }, patch) => {
    updates.push(path);
    store[path] = { ...store[path], ...patch };
  },
  setDoc: async ({ path }, data, options) => {
    store[path] = options?.merge ? { ...store[path], ...data } : data;
  },
} });
await mock.module('./firebase.js', { namedExports: {
  firestoreDb: () => ({}),
  firebaseAuth: () => ({ currentUser: { uid: '07' } }),
} });
const realThread = await import('./thread.js');
await mock.module('./thread.js', { namedExports: { ...realThread, latestInboundQuery: () => null } });

const { setReplyLater, clearReplyLaterOnSend, openThread } = await import('./actions.js');
const { rememberReplyLater } = await import('./replyLater.js');
const { createOutbox } = await import('../outbox.js');

test('sending clears only the recipient contact or group reply-later marker; opening a chat keeps it', async () => {
  const edge = (id) => 'zenUsers/07/contacts/' + id;
  store = {
    [edge('42')]: { status: 'active', notifyAll: true },
    [edge('55')]: { status: 'active' },
    [edge('G1000')]: { status: 'active' },
  };
  updates = [];
  const sync = () => rememberReplyLater('07', ['42', '55', 'G1000'].map((id) => ({ id, ...store[edge(id)] })));
  rememberReplyLater('07', []);

  for (const id of ['42', '55', 'G1000']) await setReplyLater(id, true);
  await openThread('42');
  assert.equal(store[edge('42')].replyLater, true);
  assert.equal(store[edge('42')].readAt, 2000);
  assert.equal(store[edge('42')].notifyAll, true);

  const media = { put: async () => {}, remove: async () => {} };
  let clearing;
  const outbox = createOutbox({
    load: async () => [], save: async () => {}, media, send: async () => {},
    onQueued: (item) => { clearing = clearReplyLaterOnSend(item.contactId); },
  });
  const message = (id, contactId) => ({ id, contactId, body: 'hello', createdAt: 1000 });

  await outbox.enqueue(message('m1', '42'));
  await clearing;
  assert.equal(store[edge('42')].replyLater, false);
  assert.equal(store[edge('42')].notifyAll, true);
  assert.equal(store[edge('55')].replyLater, true);
  assert.equal(store[edge('G1000')].replyLater, true);

  await outbox.enqueue(message('m2', 'G1000'));
  await clearing;
  assert.equal(store[edge('G1000')].replyLater, false);
  assert.equal(store[edge('55')].replyLater, true);

  sync();
  updates = [];
  await clearReplyLaterOnSend('42');
  rememberReplyLater('99', [{ id: '55', replyLater: true }]);
  await clearReplyLaterOnSend('55');
  assert.deepEqual(updates, []);
  assert.equal(store[edge('55')].replyLater, true);
  rememberReplyLater(null, null);
});
