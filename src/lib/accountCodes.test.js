import assert from 'node:assert/strict';
import test from 'node:test';
import { friendCodePlanOk, nextAccountCode, planFriendCodes } from './accountCodes.js';

test('planFriendCodes aliases letters without rewriting edges; skips taken slots; idempotent', () => {
  const plan = planFriendCodes({ PPX: { firstName: 'E' }, SZB: { firstName: 'A' }, '07': { firstName: 'N' } }, { 99: { uid: 'GHV' } });
  assert.match(plan.mapping.PPX, /^\d{2,}$/);
  assert.notEqual(plan.mapping.PPX, plan.mapping.SZB);
  assert.equal(plan.mapping['07'], undefined);
  assert.notEqual(plan.mapping.PPX, '07');
  assert.notEqual(plan.mapping.PPX, '99');
  assert.equal(friendCodePlanOk(plan), true);
  const again = planFriendCodes(
    { PPX: { friendCode: plan.mapping.PPX } },
    { [plan.mapping.PPX]: { uid: 'PPX' } },
  );
  assert.deepEqual(again.writes, []);
  assert.equal(nextAccountCode('x', 'y', () => false).length, 2);
});
