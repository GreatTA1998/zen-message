import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CUTOVER, LOST_KICK_MS, META, NOTIFY, PENDING_CAP, PUSH_BATCH, TOKEN_CAP, authorizedCron, cutoverExists,
  emptyNotify, handleNotifyCron, handleNotifyRoute, handleNotifySettle, handleNotifyUnsend, unsendMessage, notifyFields, pendingMessageIds,
  routeMessage, runNotifyCron, unreadTotal, settleUid, settleView, toView, trimNotify, waitingLostKick,
} from './notify.js';
import { memoryDb } from './testing/memoryDb.js';

const JST = -540;
const wall = (y, mo, d, h, mi, off = JST) => Date.UTC(y, mo - 1, d, h, mi) + off * 60000;
const settings = (patch = {}) => ({ mode: 'batched', dayHour: 23, dayMinute: 5, offsetMinutes: JST, onboarded: true, ...patch });

const sendOk = async (msgs) => ({ ok: true, sent: msgs.length, results: msgs.map(() => ({ status: 'ok' })) });
const req = (path, { auth, body } = {}) => new Request(`https://zen-message.com${path}`, {
  method: path.includes('cron') ? 'GET' : 'POST',
  headers: { ...(auth ? { authorization: auth } : {}), 'content-type': 'application/json' },
  body: body ? JSON.stringify(body) : undefined,
});

test('toView: pending zen held; receive-by visible', () => {
  const notifyDoc = {
    notify: [
      { messageId: 'z1', contactId: '07', intent: 'anytime', dueAt: 100, status: 'pending' },
      { messageId: 'r1', contactId: '07', intent: 'scheduled', dueAt: 200, status: 'pending' },
    ],
    digest: { at: 100, messageIds: ['z1'], presented: false },
  };
  const view = toView({
    uid: 'PPX', settings: settings(), edges: [{ id: '07', notifyAll: true, status: 'active' }], notifyDoc,
    messages: [{ id: 'z1', from: '07', body: 'zen', intent: 'anytime', createdAt: 1 }, { id: 'r1', from: '07', body: 'by', intent: 'scheduled', createdAt: 2 }],
    names: { '07': 'Elton' },
  });
  assert.equal(view.messages.find((m) => m.id === 'z1').visible, false);
  assert.equal(view.messages.find((m) => m.id === 'r1').visible, true);
  assert.equal(view.messages[0].contactName, 'Elton');
});

test('settleView: first settle seeds applied; Focus OFF clears pending', () => {
  const now = wall(2026, 12, 10, 22, 0);
  const notifyDoc = {
    notify: [{ messageId: 'z1', contactId: '07', intent: 'anytime', dueAt: now + 60_000, status: 'pending' }],
    digest: { at: now + 60_000, messageIds: ['z1'], presented: false }, pushOutbox: [],
  };
  const view = toView({
    uid: 'PPX', settings: settings(), edges: [{ id: '07', status: 'active' }], notifyDoc,
    messages: [{ id: 'z1', from: '07', body: 'hi', intent: 'anytime', createdAt: now - 1000 }], names: { '07': 'E' },
  });
  assert.equal(settleView(view, { settings: settings(), edges: [{ id: '07', status: 'active', readAt: 1 }], applied: null }, now).applied.settings.mode, 'batched');
  const opened = settleView(view, { settings: settings({ mode: 'relaxed' }), edges: [{ id: '07', status: 'active' }], applied: { settings: settings(), readAt: {} } }, now);
  assert.equal(opened.user.mode, 'relaxed');
});

test('notifyFields dueAt tracks digest; idle → null', () => {
  assert.equal(notifyFields({ id: 'PPX', notify: [], digest: null, pushOutbox: [] }, null, 1000).dueAt, null);
  assert.equal(notifyFields({
    id: 'PPX', mode: 'batched',
    notify: [{ messageId: 'z', status: 'pending', dueAt: 5000, intent: 'anytime', contactId: '07' }],
    digest: { at: 5000, messageIds: ['z'], presented: false }, pushOutbox: [], messages: [],
  }, null, 1000).dueAt, 5000);
});

test('routeMessage: zen holds; a realtime reply (parentId) pushes like any message; second call skips; authz', async () => {
  const now = wall(2026, 12, 10, 22, 59);
  const db = memoryDb({
    'zenUsers/PPX': settings(), 'zenUsers/PPX/contacts/07': { status: 'active', notifyAll: false }, 'zenProfiles/07': { firstName: 'Elton', avatar: null },
    'zenMessages/m-zen': { from: '07', to: 'PPX', members: ['07', 'PPX'], body: 'night', intent: 'anytime', createdAt: now, receiveBy: null, routedAt: null },
    'zenMessages/m-rt': { from: '07', to: 'PPX', members: ['07', 'PPX'], body: 'now', intent: 'realtime', createdAt: now, receiveBy: null, routedAt: null, parentId: 'm-zen' },
    'zenPushTokens/ExponentPushToken[abcdefgh]': { uid: 'PPX' },
  });
  const sent = [];
  const send = async (msgs) => { sent.push(...msgs); return sendOk(msgs); };
  const zen = await routeMessage({ db, messageId: 'm-zen', callerUid: '07', now, send });
  assert.equal(zen.routed, true);
  assert.ok(db.docs.get('zenNotify/PPX').dueAt > now);
  assert.equal(sent.length, 0);
  assert.equal((await routeMessage({ db, messageId: 'm-rt', callerUid: '07', now: now + 1, send })).routed, true);
  assert.ok(sent.length >= 1);
  assert.equal(db.docs.get('zenMessages/m-rt').parentId, 'm-zen');
  assert.equal((await routeMessage({ db, messageId: 'm-rt', callerUid: '07', now: now + 2, send })).skipped, true);
  await assert.rejects(() => routeMessage({ db, messageId: 'm-rt', callerUid: 'PPX' }), (e) => e.status === 403);
  await assert.rejects(() => routeMessage({ db, messageId: 'nope', callerUid: '07' }), (e) => e.status === 404);
});

test('settleUid: override ON reconciles held zen into a push', async () => {
  const now = wall(2026, 12, 10, 22, 0), due = now + 3_600_000;
  const db = memoryDb({
    'zenUsers/PPX': settings(), 'zenUsers/PPX/contacts/07': { status: 'active', notifyAll: true, readAt: now }, 'zenProfiles/07': { firstName: 'E' },
    'zenMessages/z1': { from: '07', to: 'PPX', body: 'held', intent: 'anytime', createdAt: now - 1000, routedAt: now - 1000 },
    'zenNotify/PPX': {
      notify: [{ messageId: 'z1', contactId: '07', intent: 'anytime', dueAt: due, status: 'pending' }],
      digest: { at: due, messageIds: ['z1'], presented: false }, pushOutbox: [], applied: { settings: settings(), readAt: {} }, dueAt: due,
    },
    'zenPushTokens/ExponentPushToken[abcdefgh]': { uid: 'PPX' },
  });
  const sent = [];
  await settleUid({ db, uid: 'PPX', now, send: async (msgs) => { sent.push(...msgs); return sendOk(msgs); } });
  assert.ok(sent.length >= 1);
});

test('waitingLostKick: recent waits; future/invalid routes now (no unrouted clog)', () => {
  const now = 1_000_000;
  assert.equal(waitingLostKick(now - 1000, now), true);
  assert.equal(waitingLostKick(now - LOST_KICK_MS - 1, now), false);
  assert.equal(waitingLostKick(now + 86_400_000, now), false);
  assert.equal(waitingLostKick(NaN, now), false);
});

test('pendingMessageIds/trimNotify/token caps bound txn and Expo fanout', () => {
  const many = Array.from({ length: PENDING_CAP + 10 }, (_, i) => ({ messageId: `m${i}`, status: 'pending', dueAt: i, intent: 'anytime', contactId: '07' }));
  assert.equal(pendingMessageIds({ notify: many }).length, PENDING_CAP);
  assert.equal(trimNotify([...many, { messageId: 'old', status: 'notified' }]).filter((i) => i.status === 'pending').length, PENDING_CAP);
  assert.ok(TOKEN_CAP >= 1 && PUSH_BATCH >= 1 && PUSH_BATCH <= 20);
});

test('runNotifyCron: settles due + routes lost kicks; future createdAt does not skip forever', async () => {
  const now = 1_000_000;
  const db = memoryDb({
    'zenUsers/PPX': settings(), 'zenUsers/PPX/contacts/07': { status: 'active' }, 'zenProfiles/07': { firstName: 'E' },
    'zenNotify/PPX': { notify: [], digest: { at: now - 10, messageIds: [], presented: false }, pushOutbox: [], applied: { settings: settings(), readAt: {} }, dueAt: now - 10 },
    'zenMessages/lost': { from: '07', to: 'PPX', body: 'late', intent: 'realtime', createdAt: now - LOST_KICK_MS - 1, receiveBy: null, routedAt: null },
    'zenMessages/fresh': { from: '07', to: 'PPX', body: 'new', intent: 'realtime', createdAt: now - 1000, receiveBy: null, routedAt: null },
    'zenMessages/future': { from: '07', to: 'PPX', body: 'far', intent: 'realtime', createdAt: now + 86_400_000, receiveBy: null, routedAt: null },
    'zenPushTokens/ExponentPushToken[abcdefgh]': { uid: 'PPX' },
  });
  const r = await runNotifyCron({ db, now, send: sendOk });
  assert.ok(r.settled >= 1);
  assert.equal(r.routed, 2);
  assert.ok(db.docs.get('zenMessages/lost').routedAt != null);
  assert.equal(db.docs.get('zenMessages/fresh').routedAt, null);
  assert.ok(db.docs.get('zenMessages/future').routedAt != null);
});

test('HTTP: bearer required; cron auth + injectable run; cutoverExists', async () => {
  assert.equal((await handleNotifyRoute(req('/api/notify/route', { body: { messageId: 'x' } }), {
    auth: { verifyIdToken: async () => { throw new Error('bad'); } }, db: memoryDb(),
  })).status, 401);
  const db = memoryDb({
    'zenUsers/PPX': settings(), 'zenUsers/PPX/contacts/07': { status: 'active' }, 'zenProfiles/07': { firstName: 'E' },
    'zenMessages/m': { from: '07', to: 'PPX', body: 'hi', intent: 'realtime', createdAt: 1, routedAt: null },
  });
  const auth = { verifyIdToken: async () => ({ uid: '07' }) };
  assert.equal((await (await handleNotifyRoute(req('/api/notify/route', { auth: 'Bearer t', body: { messageId: 'm' } }), { auth, db, send: sendOk })).json()).routed, true);
  assert.equal((await handleNotifySettle(req('/api/notify/settle', { auth: 'Bearer t' }), { auth: { verifyIdToken: async () => ({ uid: 'PPX' }) }, db })).status, 200);
  assert.equal(authorizedCron(req('/api/cron/notify'), 's'), false);
  assert.deepEqual(await (await handleNotifyCron(req('/api/cron/notify', { auth: 'Bearer k' }), { secret: 'k', run: async () => ({ settled: 2, routed: 1, retried: 0 }) })).json(), { ok: true, settled: 2, routed: 1, retried: 0 });
  assert.equal(await cutoverExists(memoryDb()), false);
  assert.equal(await cutoverExists(memoryDb({ [`${META}/${CUTOVER}`]: { at: 1 } })), true);
  assert.equal(emptyNotify().dueAt, null);
  assert.ok(NOTIFY);
});

const zenRow = (patch = {}) => ({ from: '07', to: 'PPX', members: ['07', 'PPX'], body: 'night', intent: 'anytime', createdAt: 1, receiveBy: null, routedAt: 1, ...patch });
const heldDb = async (now, rows) => {
  const db = memoryDb({
    'zenUsers/PPX': settings(), 'zenUsers/PPX/contacts/07': { status: 'active', notifyAll: false }, 'zenProfiles/07': { firstName: 'Elton' },
    'zenPushTokens/ExponentPushToken[abcdefgh]': { uid: 'PPX' },
    ...Object.fromEntries(Object.entries(rows).map(([id, r]) => [`zenMessages/${id}`, zenRow({ ...r, routedAt: null, createdAt: now })])),
  });
  for (const id of Object.keys(rows)) await routeMessage({ db, messageId: id, callerUid: '07', now, send: sendOk });
  return db;
};

test('unsendMessage: only the sender may delete; a stranger or the recipient is refused and nothing changes', async () => {
  const now = wall(2026, 12, 10, 12, 0), db = await heldDb(now, { z1: {} });
  for (const who of ['PPX', '99']) await assert.rejects(() => unsendMessage({ db, messageId: 'z1', callerUid: who, now }), (e) => e.status === 403);
  assert.ok(db.docs.has('zenMessages/z1'));
  assert.equal(db.docs.get('zenNotify/PPX').notify.length, 1);
  assert.deepEqual(await unsendMessage({ db, messageId: 'gone', callerUid: '07', now }), { deleted: false });
});

test('unsendMessage: a deleted pending zen message leaves no doc, no notify item and no digest id; the daily summary stays; others stay queued', async () => {
  const now = wall(2026, 12, 10, 12, 0), db = await heldDb(now, { z1: {}, z2: { body: 'second' } });
  assert.deepEqual(db.docs.get('zenNotify/PPX').digest.messageIds.sort(), ['z1', 'z2']);
  assert.deepEqual(await unsendMessage({ db, messageId: 'z1', callerUid: '07', now: now + 1 }), { deleted: true });
  assert.equal(db.docs.has('zenMessages/z1'), false);
  let nd = db.docs.get('zenNotify/PPX');
  assert.deepEqual(nd.notify.map((i) => i.messageId), ['z2']);
  assert.deepEqual(nd.digest.messageIds, ['z2']);
  await unsendMessage({ db, messageId: 'z2', callerUid: '07', now: now + 2 });
  nd = db.docs.get('zenNotify/PPX');
  assert.deepEqual(nd.notify, []);
  assert.deepEqual(nd.digest.messageIds, []);
  assert.equal(nd.digest.summary, true);
  assert.ok(nd.dueAt > now);
});

test('unsendMessage: works for flexible (receive-by) and realtime too; an owed realtime push for it is dropped', async () => {
  const now = wall(2026, 12, 10, 12, 0), by = now + 5 * 3_600_000, db = await heldDb(now, { r1: { intent: 'scheduled', receiveBy: by } });
  assert.equal(db.docs.get('zenNotify/PPX').notify[0].dueAt, by);
  await unsendMessage({ db, messageId: 'r1', callerUid: '07', now: now + 1 });
  assert.deepEqual(db.docs.get('zenNotify/PPX').notify, []);
  const rt = memoryDb({
    'zenMessages/n1': zenRow({ intent: 'realtime' }),
    'zenNotify/PPX': { notify: [], digest: null, pushOutbox: [{ id: 'msg-n1', plan: { data: { kind: 'realtime', messageIds: ['n1'] } } }, { id: 'msg-n2', plan: { data: { kind: 'realtime', messageIds: ['n2'] } } }] },
  });
  await unsendMessage({ db: rt, messageId: 'n1', callerUid: '07', now });
  assert.deepEqual(rt.docs.get('zenNotify/PPX').pushOutbox.map((x) => x.id), ['msg-n2']);
  assert.equal(rt.docs.has('zenMessages/n1'), false);
});

test('unsendMessage: replies are kept and move up one level (to the deleted message\'s parent, or to the root)', async () => {
  const now = wall(2026, 12, 10, 12, 0);
  const db = memoryDb({
    'zenMessages/root': zenRow({ body: 'root' }),
    'zenMessages/mid': zenRow({ body: 'mid', parentId: 'root' }),
    'zenMessages/leaf': zenRow({ from: 'PPX', to: '07', members: ['PPX', '07'], body: 'theirs', parentId: 'mid' }),
    'zenMessages/other': zenRow({ from: '55', to: '56', members: ['55', '56'], body: 'someone else', parentId: 'mid' }),
  });
  await unsendMessage({ db, messageId: 'mid', callerUid: '07', now });
  assert.equal(db.docs.get('zenMessages/leaf').parentId, 'root');
  assert.equal(db.docs.get('zenMessages/leaf').body, 'theirs');
  assert.equal(db.docs.get('zenMessages/other').parentId, 'mid', 'a doc from another pair is never touched');
  await unsendMessage({ db, messageId: 'root', callerUid: '07', now });
  assert.equal(db.docs.get('zenMessages/leaf').parentId, null);
  assert.ok(db.docs.has('zenMessages/leaf'));
});

test('an edited message that is still pending shows its new body in the later summary push', async () => {
  const now = wall(2026, 12, 10, 12, 0), db = await heldDb(now, { z1: { body: 'old text' } });
  const due = db.docs.get('zenNotify/PPX').dueAt;
  db.docs.set('zenMessages/z1', { ...db.docs.get('zenMessages/z1'), body: 'new text' });
  const sent = [];
  await settleUid({ db, uid: 'PPX', now: due + 1000, send: async (msgs) => { sent.push(...msgs); return sendOk(msgs); } });
  const digest = sent.find((m) => m.data?.kind === 'digest');
  assert.match(digest.body, /new text/);
  assert.doesNotMatch(digest.body, /old text/);
});

test('HTTP unsend: bearer required, sender only', async () => {
  const db = memoryDb({ 'zenMessages/m': zenRow() });
  assert.equal((await handleNotifyUnsend(req('/api/notify/unsend', { body: { messageId: 'm' } }), { auth: { verifyIdToken: async () => { throw new Error('bad'); } }, db })).status, 401);
  const as = (uid) => ({ verifyIdToken: async () => ({ uid }) });
  assert.equal((await handleNotifyUnsend(req('/api/notify/unsend', { auth: 'Bearer t', body: { messageId: 'm' } }), { auth: as('PPX'), db })).status, 403);
  assert.equal((await handleNotifyUnsend(req('/api/notify/unsend', { auth: 'Bearer t', body: { messageId: 'm' } }), { auth: as('07'), db })).status, 200);
  assert.equal(db.docs.has('zenMessages/m'), false);
});

test('group: route runs receive once per member except the speaker, titled by the group; a retry or a resume never notifies twice', async () => {
  const now = wall(2026, 12, 10, 12, 0), tok = (u) => `zenPushTokens/ExponentPushToken[member${u}x]`;
  const msg = (id, intent, extra = {}) => ({ from: '22', to: 'G1000', members: ['11', '22', '33', '44'], body: 'dinner?', intent, createdAt: now, receiveBy: null, routedAt: null, ...extra });
  const db = memoryDb({
    'zenUsers/11': settings(), 'zenUsers/33': settings(), 'zenUsers/44': settings(), 'zenUsers/33/contacts/G1000': { status: 'active', notifyAll: true },
    'zenProfiles/G1000': { firstName: 'Weekend', avatar: null }, 'zenProfiles/22': { firstName: 'Mina', avatar: null },
    [tok(11)]: { uid: '11' }, [tok(22)]: { uid: '22' }, [tok(33)]: { uid: '33' }, [tok(44)]: { uid: '44' },
    'zenMessages/g-rt': msg('g-rt', 'realtime'), 'zenMessages/g-zen': msg('g-zen', 'anytime'), 'zenMessages/g-half': msg('g-half', 'realtime', { routedTo: ['11'] }),
  });
  const sent = [], send = async (m) => { sent.push(...m); return sendOk(m); };
  await assert.rejects(routeMessage({ db, messageId: 'g-rt', callerUid: '11', now, send }), { code: 'forbidden' });
  assert.equal((await routeMessage({ db, messageId: 'g-rt', callerUid: '22', now, send })).routed, true);
  assert.deepEqual(sent.map((m) => m.to.slice(18, 26)).sort(), ['member11', 'member33', 'member44']);
  assert.ok(sent.every((m) => m.title === 'Weekend' && m.body === 'Mina: dinner?'));
  assert.equal(db.docs.has('zenNotify/22'), false, 'the speaker gets no copy');
  assert.deepEqual(db.docs.get('zenMessages/g-rt').routedTo, ['11', '33', '44']);
  assert.equal(db.docs.get('zenMessages/g-rt').routedAt, now);
  assert.equal((await routeMessage({ db, messageId: 'g-rt', callerUid: '22', now: now + 1, send })).skipped, true);
  assert.equal(sent.length, 3, 'retry adds nothing');
  sent.length = 0;
  await routeMessage({ db, messageId: 'g-half', callerUid: '22', now, send });
  assert.deepEqual(sent.map((m) => m.to.slice(18, 26)).sort(), ['member33', 'member44'], 'resume skips the member already routed');
  sent.length = 0;
  await routeMessage({ db, messageId: 'g-zen', callerUid: '22', now, send });
  assert.deepEqual(sent.map((m) => m.to.slice(18, 26)), ['member33'], 'zen: only the member whose star is on for the group is pushed');
  const held = db.docs.get('zenNotify/11').notify.find((i) => i.messageId === 'g-zen');
  assert.equal(held.contactId, 'G1000');
  assert.equal((await unsendMessage({ db, messageId: 'g-zen', callerUid: '22', now })).deleted, true);
  for (const u of ['11', '44']) assert.equal(db.docs.get(`zenNotify/${u}`).notify.some((i) => i.messageId === 'g-zen'), false);
});

const FS = process.env.FIRESTORE_EMULATOR_HOST;
test('emulator: route + settle against Admin SDK', { skip: !FS && 'Firestore emulator not set' }, async () => {
  process.env.FIRESTORE_EMULATOR_HOST = FS;
  const { getApps, initializeApp, deleteApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  for (const a of getApps()) await deleteApp(a);
  const app = initializeApp({ projectId: process.env.ZEN_EMULATOR_PROJECT || 'demo-zen' }, 'notify-emu');
  const db = getFirestore(app), now = Date.now(), mid = `emu-${now}`;
  await db.doc('zenUsers/PPX').set(settings());
  await db.doc('zenUsers/PPX/contacts/07').set({ status: 'active', notifyAll: false });
  await db.doc('zenProfiles/07').set({ firstName: 'E', avatar: null });
  await db.doc(`${NOTIFY}/PPX`).delete().catch(() => {});
  await db.doc(`zenMessages/${mid}`).set({ from: '07', to: 'PPX', members: ['07', 'PPX'], body: 'emu', intent: 'anytime', createdAt: now, receiveBy: null, routedAt: null });
  assert.equal((await routeMessage({ db, messageId: mid, callerUid: '07', now, send: sendOk })).routed, true);
  assert.ok((await db.doc(`${NOTIFY}/PPX`).get()).data()?.notify?.length);
  await settleUid({ db, uid: 'PPX', now: now + 1, send: sendOk });
  await deleteApp(app);
});

test('push badge: recipient unread total by the shared rule; none before the app writes read state', async () => {
  const now = wall(2026, 12, 10, 12, 0), G = 'G5000';
  const seed = {
    'zenUsers/PPX': settings({ mode: 'relaxed' }), 'zenUsers/PPX/contacts/07': { status: 'active', notifyAll: false }, ['zenUsers/PPX/contacts/' + G]: { status: 'active' },
    'zenUsers/PPX/contacts/09': { status: 'blocked' }, 'zenProfiles/07': { firstName: 'E' },
    'zenMessages/old': { from: '07', to: 'PPX', members: ['07', 'PPX'], body: 'old', intent: 'realtime', createdAt: now - 500, routedAt: now - 500 },
    'zenMessages/mine': { from: 'PPX', to: '07', members: ['PPX', '07'], body: 'me', intent: 'realtime', createdAt: now - 50, routedAt: now - 50 },
    'zenMessages/blk': { from: '09', to: 'PPX', members: ['09', 'PPX'], body: 'x', intent: 'realtime', createdAt: now - 10, routedAt: now - 10 },
    'zenMessages/g1': { from: '07', to: G, members: ['07', 'PPX'], body: 'g', intent: 'realtime', createdAt: now - 20, routedAt: now - 20 },
    'zenMessages/g2': { from: 'PPX', to: G, members: ['07', 'PPX'], body: 'g', intent: 'realtime', createdAt: now - 15, routedAt: now - 15 },
    'zenMessages/rt': { from: '07', to: 'PPX', members: ['07', 'PPX'], body: 'now', intent: 'realtime', createdAt: now, receiveBy: null, routedAt: null },
    'zenPushTokens/ExponentPushToken[abcdefgh]': { uid: 'PPX' },
  };
  const run = async (extra) => {
    const db = memoryDb({ ...seed, ...extra }), sent = [];
    await routeMessage({ db, messageId: 'rt', callerUid: '07', now, send: async (msgs) => { sent.push(...msgs); return sendOk(msgs); } });
    return { db, sent };
  };
  assert.equal((await run({})).sent[0].badge, undefined);
  const { db, sent } = await run({ 'zenReads/PPX': { at: { '07': now - 100, [G]: now - 30 } } });
  assert.equal(sent[0].badge, 2); // rt (07) + g1 (group, from someone else); old, mine, g2 and the blocked chat do not count
  assert.equal(await unreadTotal(db, 'PPX'), 2);
  db.docs.set('zenReads/PPX', { at: { '07': now, [G]: now } });
  assert.equal(await unreadTotal(db, 'PPX'), 0);
  db.docs.set('zenReads/PPX', { at: {} });
  assert.equal(await unreadTotal(db, 'PPX'), 3);
});
