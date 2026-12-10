// HoL/liveness on real expo/src modules + fake slow Firestore.
// SKIP_UNTIL_INBOX_REDESIGN: remove when cursor/inbox-redesign-041a lands (bc-db62fcaf).
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createState } from './delivery.js';

const SKIP_UNTIL_INBOX_REDESIGN = 'SKIP_UNTIL_INBOX_REDESIGN';
const READ_MS = 300, SLACK_MS = 200;

mock.module(new URL('./mediaAuth.js', import.meta.url).href, { namedExports: { mediaAuth: async () => null } });

const user = (id, subject, first) => ({
  ...createState(), id, provider: 'google', subject, identities: [{ provider: 'google', subject }],
  email: '', firstName: first, onboarded: true, pushToken: null,
  offsetMinutes: new Date().getTimezoneOffset(), contacts: [], pendingEffects: [],
});
const state = { users: { 11: user('11', 'subject-a', 'Ann'), 22: user('22', 'subject-b', 'Bo') }, sessions: { tokA: '11' } };
const doc = { name: 'x', updateTime: '2026-12-10T00:00:00Z', fields: { json: { stringValue: JSON.stringify(state) }, rev: { stringValue: 'r1' } } };

let inFlight = 0, maxInFlight = 0;
globalThis.fetch = async (url) => {
  inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
  await new Promise((r) => setTimeout(r, READ_MS));
  inFlight -= 1;
  return { ok: true, status: 200, json: async () => (String(url).includes(':commit') ? {} : doc) };
};

const { api, inboxPath } = await import(`./api.js?liveness=${Date.now()}`);
const poll = () => api(inboxPath(), { token: 'tokA' });

test('lookup and contact add settle within own latency while polls run', { skip: SKIP_UNTIL_INBOX_REDESIGN }, async () => {
  for (let i = 0; i < 3; i += 1) poll().catch(() => {});
  const t0 = Date.now();
  assert.equal((await api('/v1/person?code=22', { token: 'tokA' })).found, true);
  assert.ok(Date.now() - t0 < READ_MS + SLACK_MS, `lookup waited ${Date.now() - t0} ms`);

  for (let i = 0; i < 3; i += 1) poll().catch(() => {});
  const t1 = Date.now();
  const added = await api('/v1/contacts', { token: 'tokA', method: 'POST', body: { code: '22' } });
  assert.ok(added?.contacts?.some((c) => c.id === '22'));
  assert.ok(Date.now() - t1 < 2 * READ_MS + SLACK_MS, `add waited ${Date.now() - t1} ms`);
});

test('poll ticks never overlap and never build a backlog', { skip: SKIP_UNTIL_INBOX_REDESIGN }, async () => {
  await new Promise((r) => setTimeout(r, 500));
  let started = 0, done = 0, flight = 0, maxFlight = 0;
  maxInFlight = 0;
  const handle = setInterval(() => {
    started += 1; flight += 1; maxFlight = Math.max(maxFlight, flight);
    poll().finally(() => { flight -= 1; done += 1; });
  }, READ_MS / 2);
  await new Promise((r) => setTimeout(r, 3000));
  clearInterval(handle);
  await new Promise((r) => setTimeout(r, 2 * READ_MS + SLACK_MS));
  assert.ok(maxFlight <= 1, `overlapping polls: maxFlight=${maxFlight}`);
  assert.ok(started - done <= 1, `backlog of ${started - done}`);
  assert.ok(maxInFlight <= 1, `overlapping fetches: maxInFlight=${maxInFlight}`);
});
