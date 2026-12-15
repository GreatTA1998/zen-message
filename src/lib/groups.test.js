import assert from 'node:assert/strict';
import test from 'node:test';
import { GROUP_CAP, saveGroup } from './groups.js';
import { memoryDb } from './testing/memoryDb.js';

const friends = (me, ids) => Object.fromEntries(ids.map((id) => [`zenUsers/${me}/contacts/${id}`, { status: 'active' }]));

test('saveGroup: creates G1000 with a profile and one edge per member, then counts up; only from the adder\'s active contacts', async () => {
  const db = memoryDb({ ...friends('11', ['22', '33']), ...friends('22', ['44']), 'zenUsers/11/contacts/55': { status: 'pending-out' } });
  const g = await saveGroup({ db, callerUid: '11', name: '  Weekend crew  ', add: ['22', '33', '22'], now: 5 });
  assert.deepEqual(g, { groupId: 'G1000', members: ['11', '22', '33'] });
  assert.deepEqual(db.docs.get('zenGroups/G1000'), { members: ['11', '22', '33'], createdAt: 5 });
  assert.equal(db.docs.get('zenProfiles/G1000').firstName, 'Weekend crew');
  for (const m of ['11', '22', '33']) assert.deepEqual(db.docs.get(`zenUsers/${m}/contacts/G1000`), { status: 'active' });
  assert.equal((await saveGroup({ db, callerUid: '11', name: 'Two', add: ['22'] })).groupId, 'G1001');
  await assert.rejects(saveGroup({ db, callerUid: '11', name: 'X', add: ['55'] }), { code: 'not_a_contact' });
  await assert.rejects(saveGroup({ db, callerUid: '11', name: '', add: ['22'] }), { code: 'name_required' });
  await assert.rejects(saveGroup({ db, callerUid: '11', groupId: 'G1000', add: ['44'] }), { code: 'not_a_contact' });
});

test('saveGroup: any member adds; an existing edge (with its override) is kept; strangers and a full group are refused', async () => {
  const db = memoryDb({ ...friends('11', ['22']), ...friends('22', ['44', '66']), 'zenUsers/99/contacts/44': { status: 'active' } });
  await saveGroup({ db, callerUid: '11', name: 'Trip', add: ['22'] });
  db.docs.set('zenUsers/22/contacts/G1000', { status: 'active', notifyAll: true });
  assert.deepEqual((await saveGroup({ db, callerUid: '22', groupId: 'g1000', add: ['44'] })).members, ['11', '22', '44']);
  assert.equal(db.docs.get('zenUsers/22/contacts/G1000').notifyAll, true);
  assert.deepEqual(db.docs.get('zenUsers/44/contacts/G1000'), { status: 'active' });
  await assert.rejects(saveGroup({ db, callerUid: '99', groupId: 'G1000', add: ['44'] }), { code: 'group_not_found' });
  db.docs.set('zenGroups/G1000', { members: Array.from({ length: GROUP_CAP }, (_, i) => String(10 + i)).concat([]).slice(0, GROUP_CAP - 1).concat('22') });
  await assert.rejects(saveGroup({ db, callerUid: '22', groupId: 'G1000', add: ['66', '44'] }), { code: 'group_full' });
});
