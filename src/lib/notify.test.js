import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CUTOVER, LOST_KICK_MS, META, NOTIFY, PENDING_CAP, PUSH_BATCH, TOKEN_CAP, authorizedCron, cutoverExists,
  emptyNotify, handleNotifyCron, handleNotifyRoute, handleNotifySettle, notifyFields, pendingMessageIds,
  routeMessage, runNotifyCron, settleUid, settleView, toView, trimNotify, waitingLostKick,
} from './notify.js';

const JST = -540;
const wall = (y, mo, d, h, mi, off = JST) => Date.UTC(y, mo - 1, d, h, mi) + off * 60000;
const settings = (patch = {}) => ({ mode: 'batched', dayHour: 23, dayMinute: 5, offsetMinutes: JST, onboarded: true, ...patch });

/** Minimal admin-shaped Firestore (no emulator required). */
function memoryDb(seed = {}) {
  const docs = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  const snap = (path) => ({ exists: docs.has(path), id: path.split('/').pop(), data: () => (docs.has(path) ? structuredClone(docs.get(path)) : undefined) });
  const match = (path, field, op, value) => {
    const d = docs.get(path); if (!d) return false;
    const v = d[field];
    return op === '==' ? v === value || (value === null && v == null) : op === '<=' && typeof v === 'number' && v <= value;
  };
  const kids = (path) => {
    const p = `${path}/`;
    return [...docs.keys()].filter((k) => k.startsWith(p) && !k.slice(p.length).includes('/'));
  };
  return {
    docs,
    doc(path) {
      return {
        path,
        get: async () => snap(path),
        set: async (data, opts) => { docs.set(path, opts?.merge ? { ...(docs.get(path) || {}), ...structuredClone(data) } : structuredClone(data)); },
        update: async (data) => { if (!docs.has(path)) throw Object.assign(new Error('not-found'), { code: 'not-found' }); docs.set(path, { ...docs.get(path), ...structuredClone(data) }); },
        delete: async () => { docs.delete(path); },
      };
    },
    collection(path) {
      return {
        where(field, op, value) { return { get: async () => ({ docs: kids(path).filter((k) => match(k, field, op, value)).map(snap) }) }; },
        get: async () => ({ docs: kids(path).map(snap) }),
      };
    },
    runTransaction: async (fn) => fn({ get: (r) => r.get(), set: (r, d, o) => r.set(d, o), update: (r, d) => r.update(d) }),
  };
}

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
