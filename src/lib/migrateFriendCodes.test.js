import assert from 'node:assert/strict';
import test from 'node:test';
import { applyFriendCodes, planFriendCodes, verifyEdgesUntouched } from './migrateFriendCodes.js';

test('planFriendCodes assigns numeric aliases without touching edges/messages', () => {
  const profiles = {
    PPX: { firstName: 'Elton' },
    SZB: { firstName: 'Ada' },
    '07': { firstName: 'Numeric' },
  };
  const plan = planFriendCodes(profiles, {});
  assert.equal(plan.mapping.PPX && /^\d{2,}$/.test(plan.mapping.PPX), true);
  assert.equal(plan.mapping.SZB && /^\d{2,}$/.test(plan.mapping.SZB), true);
  assert.equal(plan.mapping['07'], undefined);
  assert.notEqual(plan.mapping.PPX, plan.mapping.SZB);
  assert.ok(!Object.values(plan.mapping).includes('07'));
  assert.equal(plan.writes.every((w) => w.kind === 'zenCodes' || w.kind === 'profile.friendCode'), true);

  const verify = verifyEdgesUntouched({
    edges: [{ owner: 'PPX', peer: 'SZB' }, { owner: 'SZB', peer: 'PPX' }],
    messages: [{ members: ['PPX', 'SZB'] }],
  }, plan);
  assert.equal(verify.ok, true);
  assert.equal(verify.edgeCount, 2);
  assert.equal(verify.messageCount, 1);
  assert.equal(verify.forbiddenWrites, 0);
});

test('planFriendCodes is idempotent when zenCodes + friendCode already set', () => {
  const profiles = { PPX: { firstName: 'Elton', friendCode: '98' } };
  const existing = { 98: { uid: 'PPX' } };
  const plan = planFriendCodes(profiles, existing);
  assert.deepEqual(plan.mapping, { PPX: '98' });
  assert.deepEqual(plan.writes, []);
  assert.deepEqual(plan.skipped, ['PPX']);
});

test('planFriendCodes avoids colliding with numeric Auth UIDs and existing aliases', () => {
  const profiles = { PPX: { firstName: 'E' }, '42': { firstName: 'N' } };
  const plan = planFriendCodes(profiles, { 99: { uid: 'GHV' } });
  assert.ok(plan.mapping.PPX);
  assert.notEqual(plan.mapping.PPX, '42');
  assert.notEqual(plan.mapping.PPX, '99');
});

test('applyFriendCodes dry-run lists sets/merges only', () => {
  const plan = planFriendCodes({ PPX: { firstName: 'E' } }, {});
  const out = applyFriendCodes(null, plan, { dryRun: true });
  assert.equal(out.dryRun, true);
  assert.ok(out.opCount >= 2);
  assert.equal(out.ops.some((o) => o.set?.path.startsWith('zenCodes/')), true);
  assert.equal(out.ops.some((o) => o.merge?.path === 'zenProfiles/PPX'), true);
});
