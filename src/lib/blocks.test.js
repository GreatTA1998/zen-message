import assert from 'node:assert/strict';
import test from 'node:test';
import { handleBlock, setBlocked } from './blocks.js';
import { leaveGroup, saveGroup } from './groups.js';
import { routeMessage } from './notify.js';
import { memoryDb } from './testing/memoryDb.js';

const now = Date.UTC(2026, 11, 15, 12);
const pair = (a, b, extra = {}) => ({ [`zenUsers/${a}/contacts/${b}`]: { status: 'active', notifyAll: true, ...extra }, [`zenUsers/${b}/contacts/${a}`]: { status: 'active' } });
const msg = (from, to, over = {}) => ({ from, to, members: [from, to], body: 'hi', intent: 'realtime', createdAt: now, receiveBy: null, routedAt: null, ...over });
const sends = () => { const sent = []; return { sent, send: async (m) => { sent.push(...m); return { ok: true, sent: m.length, results: m.map(() => ({ status: 'ok' })) }; } }; };

test('block: my edge turns blocked (override kept), theirs is untouched; unblock restores what their side says', async () => {
  const db = memoryDb(pair('11', '22'));
  assert.deepEqual(await setBlocked({ db, callerUid: '11', peer: '22' }), { blocked: true, dropped: 0 });
  assert.deepEqual(db.docs.get('zenUsers/11/contacts/22'), { status: 'blocked', notifyAll: true });
  assert.deepEqual(db.docs.get('zenUsers/22/contacts/11'), { status: 'active' });
  assert.deepEqual(await setBlocked({ db, callerUid: '11', peer: '22', blocked: false }), { blocked: false, status: 'active' });
  assert.deepEqual(db.docs.get('zenUsers/11/contacts/22'), { status: 'active', notifyAll: true });
  // a request they sent me: unblock puts it back as a request; if they withdrew it, nothing is left
  const req = memoryDb({ 'zenUsers/11/contacts/22': { status: 'pending-in' }, 'zenUsers/22/contacts/11': { status: 'pending-out' } });
  await setBlocked({ db: req, callerUid: '11', peer: '22' });
  assert.equal(req.docs.get('zenUsers/11/contacts/22').status, 'blocked');
  await setBlocked({ db: req, callerUid: '11', peer: '22', blocked: false });
  assert.equal(req.docs.get('zenUsers/11/contacts/22').status, 'pending-in');
  await setBlocked({ db: req, callerUid: '11', peer: '22' }); req.docs.delete('zenUsers/22/contacts/11');
  await setBlocked({ db: req, callerUid: '11', peer: '22', blocked: false });
  assert.equal(req.docs.has('zenUsers/11/contacts/22'), false);
  assert.deepEqual(await setBlocked({ db: req, callerUid: '11', peer: '22', blocked: false }), { blocked: false });
});

test('block: yourself, groups and junk ids are refused', async () => {
  const db = memoryDb({});
  for (const peer of ['11', 'G1000', '', 'x y']) await assert.rejects(setBlocked({ db, callerUid: '11', peer }), { code: 'person_not_found' });
  await assert.rejects(setBlocked({ db, callerUid: '', peer: '22' }), { code: 'unauthorized' });
});

test('block: their held notifications, summary entries and owed pushes are forgotten; everyone else\'s stay', async () => {
  const db = memoryDb({
    ...pair('11', '22'), ...pair('11', '33'), 'zenUsers/11': { mode: 'batched', dayHour: 19, dayMinute: 0, offsetMinutes: 0 },
    'zenMessages/a': msg('22', '11', { intent: 'anytime' }), 'zenMessages/b': msg('33', '11', { intent: 'anytime' }),
    'zenNotify/11': {
      notify: [{ messageId: 'a', contactId: '22', intent: 'anytime', dueAt: now + 1000, status: 'pending' }, { messageId: 'b', contactId: '33', intent: 'anytime', dueAt: now + 1000, status: 'pending' }],
      digest: { at: now + 1000, messageIds: ['a', 'b'], presented: false }, pushOutbox: [], applied: null, dueAt: now + 1000,
    },
  });
  assert.deepEqual(await setBlocked({ db, callerUid: '11', peer: '22', now }), { blocked: true, dropped: 1 });
  const nd = db.docs.get('zenNotify/11');
  assert.deepEqual(nd.notify.map((n) => n.messageId), ['b']);
  assert.deepEqual(nd.digest.messageIds, ['b']);
});

test('routing drops a blocked sender: no queue, no push, marked routed so the cron does not retry', async () => {
  const { sent, send } = sends();
  const db = memoryDb({
    ...pair('11', '22'), 'zenUsers/11': { mode: 'relaxed', dayHour: 19, dayMinute: 0, offsetMinutes: 0 }, 'zenProfiles/22': { firstName: 'Bo' },
    'zenMessages/m1': msg('22', '11'), 'zenPushTokens/ExponentPushToken[abcdefgh]': { uid: '11' },
  });
  await setBlocked({ db, callerUid: '11', peer: '22' });
  const r = await routeMessage({ db, messageId: 'm1', callerUid: '22', now, send });
  assert.equal(r.routed, false);
  assert.equal(sent.length, 0);
  assert.equal(db.docs.has('zenNotify/11'), false);
  assert.equal(db.docs.get('zenMessages/m1').routedAt, now);
  // unblocked, the same sender notifies again
  await setBlocked({ db, callerUid: '11', peer: '22', blocked: false });
  db.docs.set('zenMessages/m2', msg('22', '11'));
  assert.equal((await routeMessage({ db, messageId: 'm2', callerUid: '22', now, send })).routed, true);
  assert.ok(sent.length >= 1);
});

test('routing drops a blocked speaker in a group for the blocker only', async () => {
  const { sent, send } = sends();
  const db = memoryDb({
    ...pair('11', '22'), ...pair('33', '22'), 'zenUsers/11': { mode: 'relaxed', dayHour: 19, dayMinute: 0, offsetMinutes: 0 }, 'zenUsers/33': { mode: 'relaxed', dayHour: 19, dayMinute: 0, offsetMinutes: 0 },
    'zenProfiles/22': { firstName: 'Bo' }, 'zenProfiles/G1000': { firstName: 'Crew' }, 'zenUsers/11/contacts/G1000': { status: 'active' }, 'zenUsers/33/contacts/G1000': { status: 'active' },
    'zenMessages/g1': msg('22', 'G1000', { members: ['11', '22', '33'] }),
    'zenPushTokens/ExponentPushToken[aaaaaaaa]': { uid: '11' }, 'zenPushTokens/ExponentPushToken[bbbbbbbb]': { uid: '33' },
  });
  await setBlocked({ db, callerUid: '11', peer: '22' });
  await routeMessage({ db, messageId: 'g1', callerUid: '22', now, send });
  assert.equal(db.docs.has('zenNotify/11'), false);
  assert.equal(db.docs.has('zenNotify/33'), true);
  assert.deepEqual(sent.map((m) => m.to), ['ExponentPushToken[bbbbbbbb]']);
  assert.ok(db.docs.get('zenMessages/g1').routedAt);
});

test('a blocked person cannot pull the blocker into a group', async () => {
  const db = memoryDb({ ...pair('22', '11'), ...pair('22', '33') });
  await setBlocked({ db, callerUid: '11', peer: '22' });
  await assert.rejects(saveGroup({ db, callerUid: '22', name: 'Trap', add: ['11', '33'] }), { code: 'not_a_contact' });
  assert.equal((await saveGroup({ db, callerUid: '22', name: 'Fine', add: ['33'] })).groupId, 'G1000');
});

test('leaveGroup: off the member list and off my strip; strangers get not-found', async () => {
  const db = memoryDb({ ...pair('11', '22') });
  await saveGroup({ db, callerUid: '11', name: 'Crew', add: ['22'] });
  assert.deepEqual(await leaveGroup({ db, callerUid: '22', groupId: 'g1000' }), { groupId: 'G1000', left: true });
  assert.deepEqual(db.docs.get('zenGroups/G1000').members, ['11']);
  assert.equal(db.docs.has('zenUsers/22/contacts/G1000'), false);
  assert.equal(db.docs.has('zenUsers/11/contacts/G1000'), true);
  await assert.rejects(leaveGroup({ db, callerUid: '22', groupId: 'G1000' }), { code: 'group_not_found' });
  await assert.rejects(leaveGroup({ db, callerUid: '11', groupId: '22' }), { code: 'group_not_found' });
});

test('HTTP: bearer required; peer and blocked come from the body; blocked:false unblocks', async () => {
  const db = memoryDb(pair('11', '22'));
  const auth = { verifyIdToken: async (t) => (t === 'good' ? { uid: '11' } : Promise.reject(new Error('bad'))) };
  const call = (headers, body) => handleBlock(new Request('https://x/api/block', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), { db, auth });
  assert.equal((await call({}, { peer: '22' })).status, 401);
  assert.equal((await call({ authorization: 'Bearer nope' }, { peer: '22' })).status, 401);
  assert.equal((await call({ authorization: 'Bearer good' }, { peer: '11' })).status, 404);
  assert.equal((await call({ authorization: 'Bearer good' }, { peer: '22' })).status, 200);
  assert.equal(db.docs.get('zenUsers/11/contacts/22').status, 'blocked');
  assert.equal((await call({ authorization: 'Bearer good' }, { peer: '22', blocked: false })).status, 200);
  assert.equal(db.docs.get('zenUsers/11/contacts/22').status, 'active');
});
