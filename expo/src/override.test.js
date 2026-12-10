import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveDelivery, overrideFor, readOverride, starKind, OVERRIDE_ALL, OVERRIDE_DEFAULT } from './notifications/policy.js';
import { nextDueAt } from './notifications/reconcile.js';
import { createState } from './delivery.js';
import { reduce } from './testing/reduce.js';
import { createDeviceApi } from './deviceApi.js';
import { memoryStorage } from './testing/memoryStorage.js';

// Full matrix: global summary (Focus) on/off × override all/default/zen-only × intent urgent/zen/scheduled.
// "zen-only-if-exists": no such override exists in the data model; any unknown value reads as default.
const EXPECT = {
  // focus  override        intent        → path         loud  rule
  'on|all|realtime': ['immediate', true, 'override'],
  'on|all|anytime': ['immediate', true, 'override'],
  'on|all|scheduled': ['immediate', true, 'override'],
  'off|all|realtime': ['immediate', true, 'override'],
  'off|all|anytime': ['immediate', true, 'override'],
  'off|all|scheduled': ['immediate', true, 'override'],
  'on|default|realtime': ['immediate', false, 'urgent'],
  'on|default|anytime': ['digest', false, 'summary'],
  'on|default|scheduled': ['digest', false, 'receiveBy'],
  'off|default|realtime': ['immediate', false, 'focus-off'],
  'off|default|anytime': ['immediate', false, 'focus-off'],
  'off|default|scheduled': ['immediate', false, 'focus-off'],
};
const modeOf = (focus) => (focus === 'on' ? 'batched' : 'relaxed');
for (const focus of ['on', 'off']) for (const ov of ['all', 'default', 'zen-only']) for (const intent of ['realtime', 'anytime', 'scheduled']) {
  const key = `${focus}|${ov === 'zen-only' ? 'default' : ov}|${intent}`;
  test(`matrix: Focus ${focus} × override ${ov} × ${intent} → ${EXPECT[key][0]}`, () => {
    const override = readOverride({ notify: ov });
    const d = effectiveDelivery({ override, mode: modeOf(focus), intent });
    assert.deepEqual([d.path, d.loud, d.rule], EXPECT[key]);
    assert.ok(d.path === 'immediate' || d.path === 'digest', 'exactly one way');
    // The reducer (what actually runs on send) agrees with the function.
    const r = reduce({ ...createState(), mode: modeOf(focus) }, { type: 'send', id: 'm', contactId: 'ZJF', contactName: 'zjf', body: 'x', intent, override, now: Date.UTC(2026, 10, 29, 3), offsetMinutes: -540 });
    assert.equal(r.effects.some((e) => e.type === 'present'), d.path === 'immediate');
  });
}

test('override all ⇒ the global setting is irrelevant (same answer for both modes, every intent)', () => {
  for (const intent of ['realtime', 'urgent', 'anytime', 'scheduled', 'timely', undefined])
    assert.deepEqual(effectiveDelivery({ override: OVERRIDE_ALL, mode: 'batched', intent }), effectiveDelivery({ override: OVERRIDE_ALL, mode: 'relaxed', intent }));
});

test('readOverride: migration-safe for every stored shape', () => {
  for (const c of [{ notifyAll: true }, { notifyAll: 'true' }, { notifyAll: 1 }, { notify: 'all' }, { override: 'all' }]) assert.equal(readOverride(c), OVERRIDE_ALL, JSON.stringify(c));
  for (const c of [{}, { notifyAll: false }, { notifyAll: 'false' }, { notifyAll: null }, { notify: 'zen-only' }, { notify: 42 }, null, undefined, 'x'])
    assert.equal(readOverride(c), OVERRIDE_DEFAULT, JSON.stringify(c));
  // prod shapes seen in the live doc: {"id":"GHV","status":"active","notifyAll":false} and {"id":"PPX","status":"active"}
  assert.equal(readOverride({ id: 'GHV', status: 'active', notifyAll: false }), OVERRIDE_DEFAULT);
  assert.equal(readOverride({ id: 'PPX', status: 'active' }), OVERRIDE_DEFAULT);
});

test('overrideFor: ids compared normalized (case / spaces), unknown sender → default', () => {
  const me = { contacts: [{ id: 'ghv', status: 'active', notifyAll: true }, { id: 'ABC', status: 'active' }] };
  assert.equal(overrideFor(me, 'GHV'), OVERRIDE_ALL);
  assert.equal(overrideFor(me, ' g h v '), OVERRIDE_ALL);
  assert.equal(overrideFor(me, 'ABC'), OVERRIDE_DEFAULT);
  assert.equal(overrideFor(me, 'ZZZ'), OVERRIDE_DEFAULT);
  assert.equal(overrideFor(null, 'GHV'), OVERRIDE_DEFAULT);
});

test('setMode never touches overrides; star follows the same precedence', () => {
  assert.equal(starKind({ mode: 'batched', override: true }), 'override');
  assert.equal(starKind({ mode: 'relaxed', override: true }), 'override');
  assert.equal(starKind({ mode: 'relaxed' }), 'open');
  assert.equal(starKind({ mode: 'batched' }), null);
});

const NOW = Date.UTC(2026, 10, 29, 3, 0);
const held = (id, contactId, intent = 'anytime') => ({ id, contactId, contactName: contactId, body: id, intent, createdAt: NOW, releaseAt: NOW + 3600000, visible: false, direction: 'in' });

test('reconcile: held messages from an override sender are revealed + pushed loud; others stay held', () => {
  const s0 = { ...createState(), ruleSince: NOW - 1, messages: [held('a', 'ZJF'), held('b', 'OTH'), held('c', 'zjf', 'scheduled')], digest: { at: NOW + 3600000, messageIds: ['a', 'b', 'c'], presented: false } };
  const r = reduce(s0, { type: 'reconcile', overrides: new Set(['ZJF']), now: NOW });
  const pushed = r.effects.filter((e) => e.type === 'present');
  assert.deepEqual(pushed.map((e) => e.plan.messageIds?.[0] ?? e.plan.id).length, 2);
  assert.ok(pushed.every((e) => e.plan.quiet === false));
  assert.deepEqual(r.state.messages.filter((m) => !m.visible).map((m) => m.id), ['b']);
  assert.deepEqual(r.state.digest.messageIds, ['b']);
  const again = reduce(r.state, { type: 'reconcile', overrides: new Set(['ZJF']), now: NOW });
  assert.equal(again.state, r.state, 'idempotent');
  assert.equal(again.effects.length, 0);
});

test('reconcile: unstamped silent zen (old build, Focus OFF) pushes once; urgent/override ones are only stamped; history is skipped', () => {
  const vis = (id, intent, createdAt = NOW) => ({ id, contactId: 'ZJF', contactName: 'zjf', body: id, intent, createdAt, releaseAt: null, visible: true, direction: 'in' });
  const s0 = { ...createState(), mode: 'relaxed', ruleSince: NOW - 1, messages: [vis('old', 'anytime', NOW - 10), vis('z', 'anytime'), vis('u', 'realtime'), { ...vis('new', 'anytime'), rule: 'focus-off' }] };
  const r = reduce(s0, { type: 'reconcile', overrides: new Set(), now: NOW });
  assert.deepEqual(r.effects.filter((e) => e.type === 'present').length, 1);
  assert.equal(r.state.messages.find((m) => m.id === 'z').rule, 'legacy');
  assert.equal(r.state.messages.find((m) => m.id === 'u').rule, 'legacy');
  assert.equal(r.state.messages.find((m) => m.id === 'old').rule, undefined);
  const withOverride = reduce(s0, { type: 'reconcile', overrides: new Set(['ZJF']), now: NOW });
  assert.equal(withOverride.effects.filter((e) => e.type === 'present').length, 0, 'old builds already pushed override messages');
});

test('gate: a user with something to reconcile is due now (cron never skips it)', () => {
  const user = { ...createState(), ruleSince: NOW - 1, contacts: [{ id: 'ZJF', status: 'active', notifyAll: true }], messages: [held('a', 'ZJF')], digest: { at: NOW + 3600000, messageIds: ['a'], presented: false } };
  assert.equal(nextDueAt({ users: { E: user }, sessions: {} }, NOW), 0);
  const noOverride = { ...user, contacts: [{ id: 'ZJF', status: 'active' }] };
  assert.equal(nextDueAt({ users: { E: noOverride }, sessions: {} }, NOW), NOW + 3600000);
});

test('account merge (Google duplicate absorbed into Apple) keeps overrides on both sides', async () => {
  const api = createDeviceApi(memoryStorage());
  const s = (provider, subject) => api('/v1/session', { method: 'POST', body: { provider, subject } });
  const post = (token, path, body) => api(path, { token, method: 'POST', body });
  const apple = await s('apple', 'apple-elton'); await post(apple.token, '/v1/profile', { nickname: 'Elton' });
  const google = await s('google', 'google-elton'); await post(google.token, '/v1/profile', { nickname: 'Elton' });
  const friend = await s('apple', 'apple-zjf'); await post(friend.token, '/v1/profile', { nickname: 'zjf' });
  await post(apple.token, '/v1/contacts', { code: friend.user.id });
  await post(friend.token, '/v1/friend-request/accept', { contactId: apple.user.id });
  await post(apple.token, '/v1/notify-all', { contactId: friend.user.id, on: true });
  await post(friend.token, '/v1/notify-all', { contactId: apple.user.id, on: true });
  await post(apple.token, '/v1/contacts', { code: google.user.id });
  await post(google.token, '/v1/friend-request/accept', { contactId: apple.user.id });
  const again = await s('google', 'google-elton');
  assert.equal(again.user.id, apple.user.id, 'merged into the Apple id');
  const mine = await api('/v1/inbox?offset=0', { token: again.token });
  assert.equal(mine.contacts.find((c) => c.id === friend.user.id)?.notifyAll, true, "Elton's override on zjf survives");
  const theirs = await api('/v1/inbox?offset=0', { token: friend.token });
  assert.equal(theirs.contacts.find((c) => c.id === apple.user.id)?.notifyAll, true, "zjf's override on Elton survives");
});

test('notify-all accepts a differently-cased id and writes only that contact', async () => {
  const api = createDeviceApi(memoryStorage());
  const s = (subject) => api('/v1/session', { method: 'POST', body: { provider: 'apple', subject } });
  const post = (token, path, body) => api(path, { token, method: 'POST', body });
  const a = await s('a-sub'), b = await s('b-sub'), c = await s('c-sub');
  for (const [x, n] of [[a, 'A'], [b, 'B'], [c, 'C']]) await post(x.token, '/v1/profile', { nickname: n });
  for (const x of [b, c]) { await post(x.token, '/v1/contacts', { code: a.user.id }); await post(a.token, '/v1/friend-request/accept', { contactId: x.user.id }); }
  const r = await post(a.token, '/v1/notify-all', { contactId: ` ${b.user.id.toLowerCase()} `, on: true });
  assert.equal(r.contacts.find((x) => x.id === b.user.id).notifyAll, true);
  assert.equal(r.contacts.find((x) => x.id === c.user.id).notifyAll, false);
  const off = await post(a.token, '/v1/mode', { mode: 'relaxed' });
  assert.equal(off.contacts.find((x) => x.id === b.user.id).notifyAll, true);
});
