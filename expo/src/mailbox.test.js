import assert from 'node:assert/strict';
import test from 'node:test';
import { assembleBlob, projectBlob } from './mailbox.js';

const NOW = Date.UTC(2026, 11, 10, 12);
const hashToken = (t) => `h(${t})`;
const blob = () => ({
  users: {
    PPX: {
      id: 'PPX', provider: 'apple', subject: 'elton', identities: [{ provider: 'apple', subject: 'elton' }, { provider: 'google', subject: 'g1' }],
      email: 'e@x.com', firstName: 'Elton', mode: 'batched', dayHour: 19, dayMinute: 0, offsetMinutes: -480, pushToken: 'ExponentPushToken[abcdefgh]', ruleSince: 1,
      contacts: [{ id: '07', status: 'active', notifyAll: true }, { id: 'GONE', status: 'pending-out' }],
      messages: [{ id: 'm1', contactId: '07', body: 'hi', direction: 'out', visible: true, createdAt: 10 }],
      digest: null, pendingEffects: [],
    },
    '07': {
      id: '07', provider: 'google', subject: 'z7', firstName: 'Zoe', avatar: 'cat', mode: 'batched', dayHour: 8, dayMinute: 30, offsetMinutes: 0, ruleSince: 1,
      contacts: [{ id: 'PPX', status: 'active' }],
      messages: [{ id: 'm1', contactId: 'PPX', body: 'hi', direction: 'in', visible: false, intent: 'anytime', releaseAt: NOW + 60000, createdAt: 10 }],
      digest: { at: NOW + 60000, messageIds: ['m1'], presented: false }, pendingEffects: [],
    },
  },
  sessions: { tokA: 'PPX', tokB: 'PPX', tokC: '07', tokOld: 'DELETED' },
});

test('user doc = state minus messages, plus derived lookup fields and peer cards', () => {
  const { users } = projectBlob(blob(), { hashToken, now: NOW });
  const ppx = users.find((u) => u.id === 'PPX').fields;
  assert.equal(JSON.parse(ppx.json).messages, undefined);
  assert.deepEqual(ppx.identityKeys, ['apple:elton', 'google:g1']);
  assert.deepEqual(ppx.sessionKeys, ['h(tokA)', 'h(tokB)']);
  assert.equal(ppx.pushToken, 'ExponentPushToken[abcdefgh]');
  assert.deepEqual(ppx.cards, { '07': { firstName: 'Zoe', avatar: 'cat', dayHour: 8, dayMinute: 30, offsetMinutes: 0 } });
});

test('dueAt is the per-user scheduler moment (held digest), null when idle', () => {
  const { users } = projectBlob(blob(), { hashToken, now: NOW });
  assert.equal(users.find((u) => u.id === '07').fields.dueAt, NOW + 60000);
  assert.equal(users.find((u) => u.id === 'PPX').fields.dueAt, null);
});

test('each mailbox keeps its own flat copy, keyed and owned explicitly', () => {
  const { messages } = projectBlob(blob(), { hashToken, now: NOW });
  assert.deepEqual(messages.map((m) => m.id), ['PPX_m1', '07_m1']);
  assert.deepEqual({ ...messages[1].fields, json: undefined }, { ownerId: '07', peerId: 'PPX', json: undefined, visible: false, updatedAt: 10 });
});

test('issues: orphan sessions, invalid ids, duplicate message ids', () => {
  const state = blob();
  state.users.PPX.messages.push({ id: 'm1', contactId: '07' }, { id: 'a/b', contactId: '07' });
  state.users.A_B = { id: 'A_B', contacts: [], messages: [] };
  const { issues } = projectBlob(state, { hashToken, now: NOW });
  assert.deepEqual(issues, { orphanSessions: 1, invalidIds: ['PPX_a/b', 'A_B'], duplicateMessageIds: ['PPX_m1'] });
});

test('assembleBlob restores users and reports; sessions do not come back', () => {
  const state = { ...blob(), reports: [{ id: 'r1', reporterId: 'PPX', reportedId: '07' }] };
  const back = assembleBlob(projectBlob(state, { hashToken, now: NOW }));
  assert.deepEqual(back.users, state.users);
  assert.deepEqual(back.reports, state.reports);
  assert.deepEqual(back.sessions, {});
});
