import assert from 'node:assert/strict';
import test from 'node:test';
import { invertMapping, listRewrites, planIdMigration, rewriteStateIds } from './migrateIds.js';
import { isCode } from './people.js';

test('migration maps letter IDs to free two-digit slots and restores', () => {
  const state = {
    users: {
      PPX: {
        id: 'PPX', provider: 'apple', subject: 'elton', firstName: 'Elton',
        contactId: 'ZJF',
        contacts: [{ id: 'ZJF', status: 'active' }, { id: 'SZB', status: 'pending-out' }],
        messages: [{ id: 'm1', contactId: 'ZJF', contactName: 'ZJF', body: 'hi' }],
        blocked: ['SZB'],
      },
      ZJF: { id: 'ZJF', provider: 'apple', subject: 'zjf', firstName: 'Z', contacts: [{ id: 'PPX', status: 'active' }], messages: [], blocked: [] },
      SZB: { id: 'SZB', provider: 'google', subject: 'szb', firstName: 'S', contacts: [], messages: [], blocked: [] },
      '07': { id: '07', provider: 'apple', subject: 'already', firstName: 'N', contacts: [], messages: [], blocked: [] },
    },
    sessions: { tok1: 'PPX', tok2: '07' },
    reports: [{ reporterId: 'PPX', reportedId: 'SZB' }],
  };
  const mapping = planIdMigration(state);
  assert.equal(mapping['07'], '07');
  assert.equal(isCode(mapping.PPX), true);
  assert.equal(isCode(mapping.ZJF), true);
  assert.equal(isCode(mapping.SZB), true);
  assert.equal(new Set(Object.values(mapping)).size, 4);
  const next = rewriteStateIds(state, mapping);
  assert.equal(next.users[mapping.PPX].id, mapping.PPX);
  assert.equal(next.users[mapping.PPX].contactId, mapping.ZJF);
  assert.equal(next.users[mapping.PPX].contacts[0].id, mapping.ZJF);
  assert.equal(next.users[mapping.PPX].messages[0].contactId, mapping.ZJF);
  assert.equal(next.sessions.tok1, mapping.PPX);
  assert.equal(next.reports[0].reporterId, mapping.PPX);
  const restored = rewriteStateIds(next, invertMapping(mapping));
  assert.deepEqual(restored, state);
  const rows = listRewrites(state, mapping);
  assert.ok(rows.some((r) => r.kind === 'user' && r.from === 'PPX'));
  assert.ok(rows.some((r) => r.kind === 'contact'));
  assert.ok(rows.some((r) => r.kind === 'message'));
  assert.ok(rows.some((r) => r.kind === 'session'));
});
