import assert from 'node:assert/strict';
import test from 'node:test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { applyPlan, mergeMessage, notifyCutover, planBlob, writeCutover, CUTOVER } from './migrateBlob.js';

const NOW = Date.UTC(2026, 11, 10, 12);
const REF = 'zen-media:media/anon/m1-p.jpg';

/** Sanitized blob fixture (mailbox.test.js shape + sessions that must be dropped). */
const blob = () => ({
  users: {
    PPX: {
      id: 'PPX', provider: 'apple', subject: 'elton',
      identities: [{ provider: 'apple', subject: 'elton' }, { provider: 'google', subject: 'g1' }],
      email: 'e@x.com', firstName: 'Elton', avatar: null, mode: 'batched', dayHour: 19, dayMinute: 0,
      offsetMinutes: -480, onboarded: true, pushToken: 'ExponentPushToken[abcdefgh]',
      contacts: [
        { id: '07', status: 'active', notifyAll: true, readAt: 11 },
        { id: 'GONE', status: 'pending-out' },
      ],
      messages: [
        { id: 'm1', contactId: '07', body: 'hi', direction: 'out', visible: true, intent: 'realtime', createdAt: 10, photo: REF },
        { id: 'orphan', contactId: 'GONE', body: 'bye', direction: 'out', visible: true, intent: 'anytime', createdAt: 12 },
      ],
      digest: null, notify: [], pushOutbox: [], pendingEffects: [{ type: 'present' }],
    },
    '07': {
      id: '07', provider: 'google', subject: 'z7', firstName: 'Zoe', avatar: 'cat', mode: 'batched',
      dayHour: 8, dayMinute: 30, offsetMinutes: 0, onboarded: true,
      contacts: [{ id: 'PPX', status: 'active' }],
      messages: [
        { id: 'm1', contactId: 'PPX', body: 'hi', direction: 'in', visible: false, intent: 'anytime', releaseAt: NOW + 60000, createdAt: 10, photo: REF },
      ],
      digest: { at: NOW + 60000, messageIds: ['m1'], presented: false }, notify: [], pushOutbox: [],
    },
  },
  sessions: { tokA: 'PPX', tokB: 'PPX', tokC: '07', tokOld: 'DELETED' },
  reports: [{ id: 'r1', reporterId: 'PPX', reportedId: '07', messageId: 'm1', at: 99 }],
});

test('mergeMessage prefers out copy and keeps recipient releaseAt as receiveBy', () => {
  const doc = mergeMessage('m1', [
    { owner: 'PPX', msg: { direction: 'out', contactId: '07', body: 'hi', intent: 'urgent', createdAt: 10, photo: REF } },
    { owner: '07', msg: { direction: 'in', contactId: 'PPX', body: 'hi', intent: 'anytime', releaseAt: 50, createdAt: 10 } },
  ]);
  assert.equal(doc.fields.from, 'PPX');
  assert.equal(doc.fields.to, '07');
  assert.deepEqual(doc.fields.members, ['PPX', '07']);
  assert.equal(doc.fields.intent, 'realtime');
  assert.equal(doc.fields.receiveBy, 50);
  assert.equal(doc.fields.photo, REF);
  assert.ok(doc.fields.routedAt); // historical → not null
});

test('planBlob projects users/edges/identities/messages and drops sessions', () => {
  const plan = planBlob(blob());
  assert.equal(plan.summary.users, 2);
  assert.equal(plan.summary.messages, 2); // m1 merged + orphan
  assert.equal(plan.summary.sessionsDropped, 4);
  assert.equal(plan.summary.pushes, 1);
  assert.equal(plan.summary.reports, 1);
  assert.ok(plan.profiles.some((p) => p.path === 'zenProfiles/PPX' && p.fields.firstName === 'Elton'));
  assert.ok(plan.settings.some((s) => s.path === 'zenUsers/07' && s.fields.dayHour === 8));
  assert.ok(plan.edges.some((e) => e.path === 'zenUsers/PPX/contacts/07' && e.fields.notifyAll === true && e.fields.readAt === 11));
  assert.ok(plan.identities.some((i) => i.path === 'zenIdentities/apple:elton' && i.fields.uid === 'PPX'));
  assert.ok(plan.identities.some((i) => i.path === 'zenIdentities/email:e@x.com'));
  assert.ok(plan.notifies.some((n) => n.path === 'zenNotify/07' && n.fields.dueAt === NOW + 60000));
  const m1 = plan.messages.find((m) => m.id === 'm1');
  assert.deepEqual(m1.fields.members, ['PPX', '07']);
  assert.equal(m1.fields.receiveBy, NOW + 60000);
  assert.equal(plan.messages.find((m) => m.id === 'orphan').fields.to, 'GONE');
});

test('planBlob fails when a user message count would differ', () => {
  const state = blob();
  state.users.PPX.messages.push({ id: 'm1', contactId: '07', body: 'dup', direction: 'out', intent: 'anytime', createdAt: 11 });
  assert.throws(() => planBlob(state), (e) => e.code === 'message_count_mismatch');
});

test('notifyCutover dry-run counts tokens without sending', async () => {
  let called = 0;
  const out = await notifyCutover(['ExponentPushToken[a]', 'ExponentPushToken[a]', null], {
    dryRun: true,
    fetchImpl: async () => { called += 1; return { ok: true, json: async () => ({ data: [] }) }; },
  });
  assert.deepEqual(out, { dryRun: true, tokens: 1, sent: 0 });
  assert.equal(called, 0);
});

const FS = process.env.FIRESTORE_EMULATOR_HOST;
const project = process.env.ZEN_EMULATOR_PROJECT || 'demo-zen';

test('applyPlan writes cutover then docs against the Firestore emulator', { skip: !FS && 'Firestore emulator not set' }, async () => {
  process.env.GCLOUD_PROJECT = project;
  if (!getApps().length) initializeApp({ projectId: project });
  const db = getFirestore();
  // Fail fast if FIRESTORE_EMULATOR_HOST is stale (no live emulator).
  await Promise.race([
    db.doc(CUTOVER).get(),
    new Promise((_, rej) => setTimeout(() => rej(new Error('emulator_unreachable')), 3000)),
  ]);
  await writeCutover(db);
  const cut = await db.doc(CUTOVER).get();
  assert.equal(cut.exists, true);

  const plan = planBlob(blob());
  const result = await applyPlan(db, plan, { dryRun: false });
  assert.equal(result.dryRun, false);
  assert.equal(result.users, 2);

  const again = await applyPlan(db, plan, { dryRun: false }); // idempotent
  assert.equal(again.messages, 2);

  const msg = await db.doc('zenMessages/m1').get();
  assert.equal(msg.data().from, 'PPX');
  assert.equal(msg.data().to, '07');
  assert.ok(msg.data().routedAt);

  const edge = await db.doc('zenUsers/PPX/contacts/07').get();
  assert.equal(edge.data().status, 'active');

  const identity = await db.doc('zenIdentities/google:g1').get();
  assert.equal(identity.data().uid, 'PPX');

  const sessions = await db.collection('sessions').get();
  assert.equal(sessions.size, 0);
});
