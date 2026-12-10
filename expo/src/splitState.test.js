import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SPLIT_FLAGS,
  assembleUserFromParts,
  planSplitBackfill,
  projectContacts,
  projectMessages,
  projectSessions,
  projectUserDoc,
} from './splitState.js';

const sample = {
  users: {
    PPX: {
      id: 'PPX',
      provider: 'apple',
      subject: 'elton',
      firstName: 'Elton',
      contactId: 'ZJF',
      mode: 'open',
      contacts: [
        { id: 'ZJF', status: 'active', notifyAll: true },
        { id: 'SZB', status: 'pending-out' },
      ],
      messages: [
        { id: 'm1', contactId: 'ZJF', body: 'hi', direction: 'out' },
        { clientId: 'c2', contactId: 'SZB', body: 'yo' },
      ],
      blocked: ['XX'],
    },
    ZJF: {
      id: 'ZJF',
      provider: 'apple',
      subject: 'z',
      firstName: 'Z',
      contacts: [{ id: 'PPX', status: 'active' }],
      messages: [],
    },
  },
  sessions: { tok1: 'PPX', tok2: 'ZJF' },
  reports: [{ reporterId: 'PPX', reportedId: 'SZB' }],
};

test('flags default off (safety rail)', () => {
  assert.equal(SPLIT_FLAGS.dualWrite, false);
  assert.equal(SPLIT_FLAGS.dualRead, false);
  assert.equal(SPLIT_FLAGS.cutover, false);
  assert.equal(SPLIT_FLAGS.writeGranular, false);
});

test('projectUserDoc drops contacts and messages', () => {
  const doc = projectUserDoc(sample.users.PPX);
  assert.equal(doc.id, 'PPX');
  assert.equal(doc.firstName, 'Elton');
  assert.equal(doc.contacts, undefined);
  assert.equal(doc.messages, undefined);
  assert.deepEqual(doc.blocked, ['XX']);
});

test('projectContacts and projectMessages keep peer/message ids', () => {
  assert.deepEqual(projectContacts(sample.users.PPX), [
    { peerId: 'ZJF', status: 'active', notifyAll: true },
    { peerId: 'SZB', status: 'pending-out' },
  ]);
  const msgs = projectMessages(sample.users.PPX);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].messageId, 'm1');
  assert.equal(msgs[0].doc.body, 'hi');
  assert.equal(msgs[1].messageId, 'c2');
});

test('projectSessions flattens token map', () => {
  assert.deepEqual(projectSessions(sample.sessions), [
    { token: 'tok1', userId: 'PPX' },
    { token: 'tok2', userId: 'ZJF' },
  ]);
});

test('planSplitBackfill counts and lists paths', () => {
  const plan = planSplitBackfill(sample);
  assert.equal(plan.users, 2);
  assert.equal(plan.contacts, 3);
  assert.equal(plan.messages, 2);
  assert.equal(plan.sessions, 2);
  assert.equal(plan.reports, 1);
  assert.ok(plan.paths.includes('zenUsers/PPX'));
  assert.ok(plan.paths.includes('zenUsers/PPX/contacts/ZJF'));
  assert.ok(plan.paths.includes('zenUsers/PPX/messages/m1'));
  assert.ok(plan.paths.includes('zenSessions/tok1'));
  assert.ok(plan.paths.includes('zenReports/0'));
});

test('assembleUserFromParts round-trips contacts/messages', () => {
  const u = sample.users.PPX;
  const assembled = assembleUserFromParts(
    projectUserDoc(u),
    projectContacts(u),
    projectMessages(u),
  );
  assert.equal(assembled.id, 'PPX');
  assert.deepEqual(assembled.contacts, u.contacts);
  assert.equal(assembled.messages[0].id, 'm1');
  assert.equal(assembled.messages[1].id, 'c2');
  assert.equal(assembled.messages[1].body, 'yo');
});
