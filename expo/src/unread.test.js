import assert from 'node:assert/strict';
import test from 'node:test';
import { unreadCounts, syncOpenedAt } from './delivery.js';
const toMessage = (r, uid) => ({ id: r.id, contactId: r.to.startsWith('G_') ? r.to : r.to === 'A' ? r.from : r.to, createdAt: r.createdAt, direction: r.from === uid ? 'out' : 'in' });

const G = 'G_TEAM';
const contacts = [{ id: 'B' }, { id: 'C' }, { id: 'D', status: 'pending-in' }, { id: G }];
// rows as the inbox listeners deliver them: DM rows are inbound only; group rows are everyone's
const dm = (peer, t) => toMessage({ id: peer + t, from: peer, to: 'A', createdAt: t }, 'A');
const grp = (from, t) => toMessage({ id: G + from + t, from, to: G, createdAt: t }, 'A');
const sum = (u) => Object.values(u).reduce((a, b) => a + b, 0);

test('unread counts: messages per chat, summed for the app badge', () => {
  const ms = [dm('B', 5), dm('B', 6), dm('B', 7), dm('C', 3), dm('D', 9)];
  const opened = { B: 5, C: 3, D: 0, [G]: 0 };
  const u = unreadCounts(contacts, null, ms, opened);
  assert.deepEqual(u, { B: 2 });
  assert.equal(sum(u), 2);
});

test('unread counts: opening a chat clears its share; the chat on screen is never unread', () => {
  const ms = [dm('B', 5), dm('B', 6), dm('C', 8), dm('C', 9), dm('C', 10)];
  let opened = { B: 4, C: 7 };
  assert.deepEqual(unreadCounts(contacts, null, ms, opened), { B: 2, C: 3 });
  assert.deepEqual(unreadCounts(contacts, 'C', ms, opened), { B: 2 });
  opened = syncOpenedAt(opened, contacts, ms, 'C'); // viewing C marks it read
  assert.deepEqual(unreadCounts(contacts, null, ms, opened), { B: 2 });
  const later = [...ms, dm('C', 11)];
  assert.deepEqual(unreadCounts(contacts, null, later, opened), { B: 2, C: 1 });
  assert.deepEqual(unreadCounts(contacts, 'C', later, opened), { B: 2 });
});

test('unread counts: groups skip my own messages, and my later reply reads earlier ones', () => {
  const opened = { B: 0, C: 0, [G]: 1 };
  assert.deepEqual(unreadCounts(contacts, null, [grp('B', 2), grp('C', 3), grp('B', 4)], opened), { [G]: 3 });
  assert.deepEqual(unreadCounts(contacts, null, [grp('B', 2), grp('C', 3), grp('A', 4)], opened), {});
  assert.deepEqual(unreadCounts(contacts, null, [grp('B', 2), grp('A', 3), grp('C', 4), grp('C', 5)], opened), { [G]: 2 });
});

test('unread counts: first sight of a contact is not unread (syncOpenedAt seeds it), pending and unknown ids ignored', () => {
  const ms = [dm('B', 5), dm('D', 9)];
  const opened = syncOpenedAt({}, contacts, ms, null);
  assert.deepEqual(unreadCounts(contacts, null, ms, opened), {});
  assert.deepEqual(unreadCounts([...contacts, { id: 'E' }], null, [...ms, dm('E', 2), { contactId: 'ZZ', direction: 'in', createdAt: 50 }], { ...opened, E: 1 }), { E: 1 });
});
