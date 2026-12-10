import assert from 'node:assert/strict';
import test from 'node:test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { applyPlan, mergeMessage, notifyCutover, planBlob, writeCutover, CUTOVER } from './migrateBlob.js';

const NOW = Date.UTC(2026, 11, 10, 12);
const REF = 'zen-media:media/anon/m1-p.jpg';
/** 1×1 PNG — live-blob shape for media-only messages that still use data: URIs. */
const INLINE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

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

/** Live cutover shape: media-only sticker/photo still stored as data: URIs (not zen-media refs). */
const liveInlineShape = () => ({
  users: {
    PPX: {
      id: 'PPX', provider: 'apple', subject: 'a', firstName: 'Elton', mode: 'batched', dayHour: 19, dayMinute: 0,
      offsetMinutes: 0, onboarded: true, contacts: [{ id: 'GHV', status: 'active' }, { id: 'S36', status: 'active' }],
      messages: [
        { id: 'txt', contactId: 'GHV', body: 'hi', direction: 'out', intent: 'anytime', createdAt: 1 },
        { id: 'sticker-pair', contactId: 'GHV', body: '', direction: 'out', intent: 'realtime', createdAt: 2, sticker: INLINE },
        { id: 'photo-orphan', contactId: 'S36', body: '', direction: 'out', intent: 'anytime', createdAt: 3, photo: INLINE },
      ],
    },
    GHV: {
      id: 'GHV', provider: 'apple', subject: 'b', firstName: 'zjf', mode: 'batched', dayHour: 19, dayMinute: 0,
      offsetMinutes: 0, onboarded: true, contacts: [{ id: 'PPX', status: 'active' }],
      messages: [
        { id: 'txt', contactId: 'PPX', body: 'hi', direction: 'in', intent: 'anytime', createdAt: 1 },
        { id: 'sticker-pair', contactId: 'PPX', body: '', direction: 'in', intent: 'realtime', createdAt: 2, sticker: INLINE },
      ],
    },
    '23Q': {
      id: '23Q', provider: 'apple', subject: 'c', firstName: 'A', mode: 'batched', dayHour: 19, dayMinute: 0,
      offsetMinutes: 0, onboarded: true, contacts: [{ id: 'HXP', status: 'active' }],
      messages: [{ id: 'draw', contactId: 'HXP', body: '', direction: 'out', intent: 'anytime', createdAt: 4, sticker: INLINE }],
    },
    HXP: {
      id: 'HXP', provider: 'apple', subject: 'd', firstName: 'B', mode: 'batched', dayHour: 19, dayMinute: 0,
      offsetMinutes: 0, onboarded: true, contacts: [{ id: '23Q', status: 'active' }],
      messages: [{ id: 'draw', contactId: '23Q', body: '', direction: 'in', intent: 'anytime', createdAt: 4, sticker: INLINE }],
    },
  },
  sessions: {},
});

test('mergeMessage prefers out copy and keeps recipient releaseAt as receiveBy', () => {
  const { doc } = mergeMessage('m1', [
    { owner: 'PPX', msg: { direction: 'out', contactId: '07', body: 'hi', intent: 'urgent', createdAt: 10, photo: REF } },
    { owner: '07', msg: { direction: 'in', contactId: 'PPX', body: 'hi', intent: 'anytime', releaseAt: 50, createdAt: 10 } },
  ]);
  assert.equal(doc.fields.from, 'PPX');
  assert.equal(doc.fields.to, '07');
  assert.deepEqual(doc.fields.members, ['PPX', '07']);
  assert.equal(doc.fields.intent, 'realtime');
  assert.equal(doc.fields.receiveBy, 50);
  assert.equal(doc.fields.photo, REF);
  assert.equal(doc.inlineMedia, false);
  assert.ok(doc.fields.routedAt); // historical → not null
});

test('mergeMessage keeps media-only inline data URIs (live blob shape)', () => {
  const { doc } = mergeMessage('draw', [
    { owner: '23Q', msg: { direction: 'out', contactId: 'HXP', body: '', intent: 'anytime', createdAt: 4, sticker: INLINE } },
    { owner: 'HXP', msg: { direction: 'in', contactId: '23Q', body: '', intent: 'anytime', createdAt: 4, sticker: INLINE } },
  ]);
  assert.equal(doc.fields.body, '');
  assert.equal(doc.fields.sticker, INLINE);
  assert.equal(doc.inlineMedia, true);
  assert.equal(doc.fields.from, '23Q');
  assert.equal(doc.fields.to, 'HXP');
});

test('mergeMessage enumerates empty drops instead of returning null', () => {
  const { drop } = mergeMessage('x', [
    { owner: 'PPX', msg: { direction: 'out', contactId: '07', body: '  ', intent: 'anytime', createdAt: 1 } },
  ]);
  assert.deepEqual(drop, { id: 'x', reason: 'empty' });
});

test('planBlob projects users/edges/identities/messages and drops sessions', () => {
  const plan = planBlob(blob());
  assert.equal(plan.summary.users, 2);
  assert.equal(plan.summary.messages, 2); // m1 merged + orphan
  assert.equal(plan.summary.sessionsDropped, 4);
  assert.equal(plan.summary.pushes, 1);
  assert.equal(plan.summary.reports, 1);
  assert.equal(plan.summary.inlineMedia, 0);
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

test('planBlob keeps live-shaped inline media-only messages (no count mismatch)', () => {
  const plan = planBlob(liveInlineShape());
  assert.equal(plan.summary.messages, 4); // txt, sticker-pair, photo-orphan, draw
  assert.equal(plan.summary.inlineMedia, 3);
  assert.equal(plan.messages.find((m) => m.id === 'sticker-pair').fields.sticker, INLINE);
  assert.equal(plan.messages.find((m) => m.id === 'photo-orphan').fields.photo, INLINE);
  assert.equal(plan.messages.find((m) => m.id === 'draw').fields.from, '23Q');
});

test('planBlob fails when a user message count would differ', () => {
  const state = blob();
  state.users.PPX.messages.push({ id: 'm1', contactId: '07', body: 'dup', direction: 'out', intent: 'anytime', createdAt: 11 });
  assert.throws(() => planBlob(state), (e) => e.code === 'message_count_mismatch');
});

test('planBlob enumerates empty drops', () => {
  const state = blob();
  state.users.PPX.messages.push({ id: 'blank', contactId: '07', body: '', direction: 'out', intent: 'anytime', createdAt: 99 });
  assert.throws(() => planBlob(state), (e) => e.code === 'message_drops' && e.drops.some((d) => d.id === 'blank' && d.reason === 'empty'));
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
