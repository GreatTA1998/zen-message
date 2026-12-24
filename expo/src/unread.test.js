import assert from 'node:assert/strict';
import test from 'node:test';
import { isUnread, newestByChat, unreadCounts, unreadTerms } from './unread.js';

const G = 'G1234';
const contacts = [{ id: '22' }, { id: '33' }, { id: '44', status: 'pending-in' }, { id: G }];
const msg = (contactId, createdAt, direction = 'in') => ({ contactId, createdAt, direction });
const sum = (u) => Object.values(u).reduce((a, b) => a + b, 0);

test('unread rule: from someone else, after lastRead', () => {
  assert.equal(isUnread(false, 6, 5), true);
  assert.equal(isUnread(false, 5, 5), false);
  assert.equal(isUnread(true, 9, 5), false);
  assert.equal(isUnread(false, 1, undefined), true);
});

test('unread counts per chat, summed for the icon badge; pending and the open chat are 0', () => {
  const ms = [msg('22', 5), msg('22', 6), msg('22', 7), msg('33', 3), msg('44', 9), msg('22', 8, 'out')];
  const u = unreadCounts(contacts, null, ms, { 22: 5, 33: 3 });
  assert.deepEqual(u, { 22: 2 });
  assert.equal(sum(u), 2);
  assert.deepEqual(unreadCounts(contacts, '22', ms, { 22: 5 }), { 33: 1 });
  assert.deepEqual(unreadCounts(contacts, null, ms, {}), { 22: 3, 33: 1 });
});

test('groups: others count, mine never; sending moves lastRead so no group special case', () => {
  const ms = [msg(G, 2), msg(G, 3), msg(G, 4, 'out'), msg(G, 5)];
  assert.deepEqual(unreadCounts(contacts, null, ms, { [G]: 1 }), { [G]: 3 });
  assert.deepEqual(unreadCounts(contacts, null, ms, { [G]: 4 }), { [G]: 1 }); // sent at 4 wrote lastRead 4
});

test('newestByChat seeds lastRead with each chat newest message', () => {
  const ms = [msg('22', 5), msg('22', 9, 'out'), msg(G, 3)];
  assert.deepEqual(newestByChat(ms), { 22: 9, [G]: 3 });
  assert.deepEqual(unreadCounts(contacts, null, ms, newestByChat(ms)), {});
});

test('server count terms match the rule: DM inbound only; group all minus mine', () => {
  assert.deepEqual(unreadTerms('11', '22'), [[1, [['from', '==', '22'], ['to', '==', '11']]]]);
  assert.deepEqual(unreadTerms('11', G), [[1, [['to', '==', G]]], [-1, [['from', '==', '11'], ['to', '==', G]]]]);
});
