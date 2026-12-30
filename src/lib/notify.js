/**
 * Server notify over Firestore (realtime-delivery §6). View adapter bridges zenNotify ↔ pure
 * notification modules; P8 deletes the adapter. Reuses policy/schedule/reconcile/outbox/expoPush unchanged.
 */
import { MESSAGE, PROFILE, PUSH, USER, edgePath, isGroupId, normalizeId } from '../../expo/src/data/schema.js';
import { EXPO_PUSH_URL, pushMessage, sendExpoPushes } from '../../expo/src/expoPush.js';
import { nextDueAt } from '../../expo/src/notifications/gate.js';
import { applyPushOutcome, enqueuePushes } from '../../expo/src/notifications/outbox.js';
import { overrideFor } from '../../expo/src/notifications/policy.js';
import { settle } from '../../expo/src/notifications/reconcile.js';
import { READ, unreadTerms } from '../../expo/src/unread.js';
import { holdDigest, receive, rezone, seenContact, setMode, setSchedule, setSummaryInterval } from '../../expo/src/notifications/schedule.js';
import { adminAuth, adminDb } from './admin.js';

export const NOTIFY = 'zenNotify', LOST_KICK_MS = 30_000;
/** Caps so a hostile/noisy client can't blow the Admin txn (500 docs) or the shared cron/Expo budget. */
export const PENDING_CAP = 40, TOKEN_CAP = 5, PUSH_BATCH = 20, CRON_ROUTE_CAP = 25;
const TOKEN_RE = /^ExponentPushToken\[[A-Za-z0-9_-]{8,160}\]$/;
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (code, status) => Object.assign(new Error(code), { code, status });
const ms = (v) => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : null);
/** True while a lost-kick wait is still owed. Future/invalid createdAt is due now (can't clog the unrouted query). */
export const waitingLostKick = (createdAt, now) => Number.isFinite(createdAt) && createdAt <= now && createdAt > now - LOST_KICK_MS;
export const authorizedCron = (request, secret) => !secret || request.headers.get('authorization') === `Bearer ${secret}`;
export const emptyNotify = () => ({ notify: [], digest: null, pushOutbox: [], applied: null, dueAt: null });
const settingsOf = (d) => ({ mode: d?.mode === 'relaxed' ? 'relaxed' : 'batched', dayHour: d?.dayHour ?? 19, dayMinute: d?.dayMinute ?? 0, offsetMinutes: d?.offsetMinutes ?? 0, intervalDays: [1, 2, 3, 7].includes(d?.intervalDays) ? d.intervalDays : 1, anchorDate: typeof d?.anchorDate === 'string' ? d.anchorDate : null });
const readAtMap = (edges) => Object.fromEntries(edges.filter((e) => typeof e.readAt === 'number').map((e) => [e.id, e.readAt]));
/** The thread a message belongs to for its recipients: the group, or the sender of a DM. */
const chatOf = (m) => normalizeId(isGroupId(m.to) ? m.to : m.from);
/** Everyone a message notifies: each group member except the speaker, or the DM recipient. */
const recipientsOf = (m) => (isGroupId(m.to)
  ? [...new Set((m.members || []).map(normalizeId))].filter((id) => id !== normalizeId(m.from))
  : [normalizeId(m.to)]);
/** One incoming row for a recipient's notify view. A group row is titled by the group and its body names the speaker. */
function incomingRow(m, names, now) {
  const chat = chatOf(m), text = m.body || (m.sticker ? 'Drawing' : m.photo ? 'Photo' : m.file ? (m.file.name || 'Audio file') : '');
  return {
    id: String(m.id), contactId: chat, contactName: names[chat] || chat, body: isGroupId(m.to) ? (names[m.from] || m.from) + ': ' + text : m.body || '',
    photo: m.photo || null, sticker: m.sticker || null, intent: m.intent, createdAt: m.createdAt || now, direction: 'in',
  };
}
const queuePresents = (user, effects, now) => enqueuePushes(user, (effects || []).filter((e) => e?.type === 'present'), now);
/** Newest pending message ids only (keeps route txn well under Firestore's 500-doc limit). */
export function pendingMessageIds(notifyDoc, excludeId, cap = PENDING_CAP) {
  return (notifyDoc?.notify || []).filter((i) => i?.status === 'pending' && i.messageId && String(i.messageId) !== excludeId)
    .map((i) => String(i.messageId)).slice(-cap);
}
export function trimNotify(notify) {
  const list = Array.isArray(notify) ? notify : [];
  const pending = list.filter((i) => i?.status === 'pending').slice(-PENDING_CAP);
  const done = list.filter((i) => i && i.status !== 'pending').slice(-20);
  return [...done, ...pending];
}

/** Blob-era user view. `settings` is applied (settle) or live (route). */
export function toView({ uid, settings, edges = [], notifyDoc = emptyNotify(), messages = [], names = {} }) {
  const pending = new Map((notifyDoc.notify || []).filter((i) => i?.status === 'pending').map((i) => [String(i.messageId), i]));
  const s = settingsOf(settings);
  return {
    id: uid, ...s, dailySummary: true,
    contacts: edges.map((e) => ({ id: e.id, notifyAll: e.notifyAll === true, status: e.status })),
    messages: messages.map((m) => {
      const item = pending.get(String(m.id));
      return { ...incomingRow(m, names, m.createdAt), visible: !(item && m.intent === 'anytime'), releaseAt: item?.dueAt ?? null, rule: 'stored' };
    }),
    notify: notifyDoc.notify || [], digest: notifyDoc.digest || null, pushOutbox: notifyDoc.pushOutbox || [],
    pushToken: 'pending', pendingEffects: [],
  };
}

export function notifyFields(user, applied, now = Date.now()) {
  const next = { ...user, pendingEffects: [], ruleSince: Number.isFinite(user.ruleSince) ? user.ruleSince : now, notify: trimNotify(user.notify) };
  return { notify: next.notify, digest: next.digest || null, pushOutbox: (next.pushOutbox || []).slice(-50), applied: applied || null, dueAt: nextDueAt({ users: { [next.id]: next } }, now) };
}

/** Settings/readAt diffs → reconcile + release. */
export function settleView(view, { settings, edges, applied }, now) {
  let user = view, effects = [];
  const live = settingsOf(settings), prev = applied?.settings, run = (r) => { user = r.state; effects = effects.concat(r.effects); };
  if (prev) {
    if (prev.mode !== live.mode) run(setMode(user, live.mode, now));
    if (prev.dayHour !== live.dayHour || prev.dayMinute !== live.dayMinute) run(setSchedule(user, live.dayHour, live.dayMinute, now, live.offsetMinutes));
    if ((prev.intervalDays ?? 1) !== live.intervalDays || (prev.anchorDate ?? null) !== live.anchorDate) run(setSummaryInterval(user, live.intervalDays, now, live.offsetMinutes, live.anchorDate));
    if (prev.offsetMinutes !== live.offsetMinutes) run(rezone(user, live.offsetMinutes, now));
    const was = applied.readAt || {};
    for (const e of edges) if (e.status === 'active' && typeof e.readAt === 'number' && e.readAt > (was[e.id] || 0)) run(seenContact(user, e.id, now));
  }
  user = { ...user, ...live };
  run(settle(user, now));
  return { user, effects, applied: { settings: live, readAt: readAtMap(edges) } };
}

function coerce(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const out = { ...raw };
  for (const k of ['createdAt', 'receiveBy', 'routedAt', 'dueAt', 'readAt', 'updatedAt']) if (k in out) out[k] = ms(out[k]) ?? out[k];
  if (Array.isArray(out.notify)) out.notify = out.notify.map((i) => (i ? { ...i, dueAt: ms(i.dueAt) ?? i.dueAt } : i));
  if (out.digest?.at != null) out.digest = { ...out.digest, at: ms(out.digest.at) ?? out.digest.at };
  return out;
}

async function loadEdges(db, uid) {
  return (await db.collection(`${USER}/${uid}/contacts`).get()).docs.map((d) => ({ id: d.id, ...coerce(d.data()) }));
}
async function loadMessages(db, ids) {
  const out = [];
  for (const id of ids) { const s = await db.doc(`${MESSAGE}/${id}`).get(); if (s.exists) out.push({ id: s.id, ...coerce(s.data()) }); }
  return out;
}
async function loadNames(db, uids) {
  const names = {};
  await Promise.all([...new Set(uids)].map(async (id) => { const s = await db.doc(`${PROFILE}/${id}`).get(); names[id] = s.exists ? (s.data()?.firstName || id) : id; }));
  return names;
}
async function listPushTokens(db, uid) {
  return (await db.collection(PUSH).where('uid', '==', normalizeId(uid)).get()).docs.map((d) => d.id)
    .filter((t) => TOKEN_RE.test(t)).slice(0, TOKEN_CAP);
}

/** Recipient's unread total for the push badge: the app's rule (expo/src/unread.js) as count queries per chat. Null until their app has written read state. */
export async function unreadTotal(db, uid) {
  const read = await db.doc(`${READ}/${uid}`).get();
  if (!read.exists) return null;
  const at = read.data()?.at || {}, chats = (await loadEdges(db, uid)).filter((e) => e.status === 'active').map((e) => normalizeId(e.id));
  const parts = await Promise.all(chats.flatMap((chat) => unreadTerms(uid, chat).map(async ([sign, filters]) => {
    const q = filters.reduce((acc, [f, op, v]) => acc.where(f, op, v), db.collection(MESSAGE).where('members', 'array-contains', uid));
    return sign * (await q.where('createdAt', '>', Number(at[chat]) || 0).orderBy('createdAt', 'desc').count().get()).data().count;
  })));
  return Math.max(0, parts.reduce((a, b) => a + b, 0));
}

/** Push owed entries to every valid token (capped); applyPushOutcome; drop dead token docs. */
async function flushPushes({ db, uid, user, entries, send = sendExpoPushes, endpoint = EXPO_PUSH_URL, now = Date.now() }) {
  const tokens = await listPushTokens(db, uid);
  if (!tokens.length || !entries?.length) return { results: [], user };
  const badge = await unreadTotal(db, uid).catch((e) => { console.warn('[zen push] badge', e?.message || e); return null; });
  const wires = entries.flatMap((entry) => tokens.map((token) => ({ outboxId: entry.id, token, message: { ...pushMessage(token, entry.plan), ...(badge == null ? {} : { badge }) } }))).slice(0, PUSH_BATCH);
  const sent = await send(wires.map((w) => w.message), fetch, endpoint);
  const dead = new Set(), byId = new Map();
  for (let i = 0; i < wires.length; i += 1) {
    const w = wires[i], st = sent.results[i]?.status || 'retry';
    if (st === 'unregistered') dead.add(w.token);
    (byId.get(w.outboxId) || byId.set(w.outboxId, { statuses: [] }).get(w.outboxId)).statuses.push(st);
  }
  const outcomes = [...byId.entries()].map(([outboxId, { statuses }]) => ({
    outboxId, userId: uid, to: null,
    status: statuses.includes('ok') ? 'ok' : statuses.every((s) => s === 'unregistered') ? 'unregistered' : 'retry',
  }));
  const next = { ...applyPushOutcome({ ...user, pushToken: tokens[0] }, outcomes, now), pushToken: tokens[0], pendingEffects: [] };
  const applied = user.applied ?? (await db.doc(`${NOTIFY}/${uid}`).get()).data()?.applied ?? null;
  await db.doc(`${NOTIFY}/${uid}`).set(notifyFields(next, applied, now), { merge: true });
  await Promise.all([...dead].map((t) => db.doc(`${PUSH}/${t}`).delete().catch(() => {})));
  return { results: outcomes, user: next };
}

async function bearerUid(request, auth) {
  const m = /^Bearer\s+(\S+)/i.exec(request.headers.get('authorization') || '');
  if (!m) return null;
  try { return (await auth.verifyIdToken(m[1])).uid; } catch { return null; }
}

/** Route one message. Caller must be `from`. Each recipient is its own transaction; a group message records who is done in
 *  `routedTo`, so a retry (or the cron) skips them. `routedAt` is set once everyone is in, as for a DM. */
export async function routeMessage({ db, messageId, callerUid, now = Date.now(), send } = {}) {
  const id = String(messageId || '');
  if (!id) throw fail('message_required', 400);
  const snap = await db.doc(`${MESSAGE}/${id}`).get();
  if (!snap.exists) throw fail('not_found', 404);
  const head = coerce(snap.data());
  if (normalizeId(head.from) !== normalizeId(callerUid)) throw fail('forbidden', 403);
  let routed = false;
  for (const to of recipientsOf(head)) if (await routeTo({ db, id, to, now, send })) routed = true;
  return { routed, skipped: !routed, uid: normalizeId(head.to) };
}

/** Message fields after one more recipient is done: a DM is routed; a group is routed once every member is in. */
function doneFields(msg, done, to, now) {
  const routedTo = [...done, to];
  return !isGroupId(msg.to) ? { routedAt: now } : { routedTo, ...(recipientsOf(msg).every((r) => routedTo.includes(r)) ? { routedAt: now } : {}) };
}

async function routeTo({ db, id, to, now, send }) {
  let pack = null;
  await db.runTransaction(async (tx) => {
    const msgRef = db.doc(`${MESSAGE}/${id}`), msgSnap = await tx.get(msgRef);
    if (!msgSnap.exists) return;
    const msg = { id, ...coerce(msgSnap.data()) }, group = isGroupId(msg.to), done = msg.routedTo || [];
    if (msg.routedAt != null || done.includes(to)) return;
    const chat = chatOf(msg), notifyRef = db.doc(`${NOTIFY}/${to}`);
    const [userSnap, notifySnap, edgeSnap, chatSnap, speakerSnap, fromSnap] = await Promise.all([
      tx.get(db.doc(`${USER}/${to}`)), tx.get(notifyRef), tx.get(db.doc(edgePath(to, chat))), tx.get(db.doc(`${PROFILE}/${chat}`)),
      group ? tx.get(db.doc(`${PROFILE}/${msg.from}`)) : null, tx.get(db.doc(edgePath(to, msg.from))),
    ]);
    // Blocked sender: the recipient is marked done and nothing is queued, notified or pushed (a group message too).
    if (fromSnap.data()?.status === 'blocked') { tx.update(msgRef, doneFields(msg, done, to, now)); return; }
    const settings = settingsOf(userSnap.exists ? userSnap.data() : null);
    const notifyDoc = notifySnap.exists ? coerce(notifySnap.data()) : emptyNotify();
    const edge = edgeSnap.exists ? { id: chat, ...coerce(edgeSnap.data()) } : { id: chat, status: 'active', notifyAll: false };
    const refMsgs = [];
    for (const rid of pendingMessageIds(notifyDoc, id)) {
      const s = await tx.get(db.doc(`${MESSAGE}/${rid}`));
      if (s.exists) refMsgs.push({ id: s.id, ...coerce(s.data()) });
    }
    const nameOf = (s, fb) => (s?.exists ? (s.data()?.firstName || fb) : fb);
    const names = { [chat]: nameOf(chatSnap, chat), ...(group ? { [msg.from]: nameOf(speakerSnap, msg.from) } : {}) };
    const view = toView({ uid: to, settings, edges: [edge], notifyDoc, messages: refMsgs, names });
    const incoming = { ...incomingRow(msg, names, now), visible: false, releaseAt: null };
    const received = receive(view, incoming, { override: overrideFor(view, chat), now, offsetMinutes: settings.offsetMinutes, releaseAt: msg.receiveBy });
    const queued = queuePresents(received.state, received.effects, now);
    const applied = notifyDoc.applied || { settings, readAt: {} }, fields = notifyFields(queued.user, applied, now);
    tx.set(notifyRef, fields, { merge: true });
    tx.update(msgRef, doneFields(msg, done, to, now));
    pack = { user: queued.user, added: queued.added, fields };
  });
  if (pack?.added?.length) await flushPushes({ db, uid: to, user: { ...pack.user, applied: pack.fields.applied }, entries: pack.added, send, now });
  return Boolean(pack);
}

/** zenNotify fields after these messages are forgotten: gone from the queue, the digest and the owed pushes (unsend, and blocking their sender). */
export function forgetMessages(uid, nd, ids, settings, now) {
  const owes = (x) => (x?.plan?.data?.messageIds || []).some((m) => ids.has(m));
  const notifyDoc = {
    ...nd, notify: (nd.notify || []).filter((i) => !ids.has(String(i?.messageId))),
    digest: nd.digest && { ...nd.digest, messageIds: (nd.digest.messageIds || []).filter((m) => !ids.has(m)) },
    pushOutbox: (nd.pushOutbox || []).filter((x) => !(owes(x) && x.plan.data.messageIds.every((m) => ids.has(m)))),
  };
  const view = toView({ uid, settings, notifyDoc });
  return notifyFields(holdDigest(view, now, view.offsetMinutes).state, nd.applied, now);
}

/** Sender hard-deletes a message (no tombstone). Its replies move up to its parent; every recipient's notify queue, digest and owed pushes forget it. */
export async function unsendMessage({ db, messageId, callerUid, now = Date.now() } = {}) {
  const id = String(messageId || '');
  if (!id) throw fail('message_required', 400);
  let deleted = false;
  await db.runTransaction(async (tx) => {
    const ref = db.doc(`${MESSAGE}/${id}`), snap = await tx.get(ref);
    if (!snap.exists) return;
    const msg = snap.data();
    if (normalizeId(msg.from) !== normalizeId(callerUid)) throw fail('forbidden', 403);
    const pair = new Set([msg.from, msg.to].map(normalizeId));
    const sameChat = (k) => (isGroupId(msg.to) ? normalizeId(k.to) === normalizeId(msg.to) : pair.has(normalizeId(k.from)) && pair.has(normalizeId(k.to)));
    const tos = recipientsOf(msg), kids = await tx.get(db.collection(MESSAGE).where('parentId', '==', id));
    const reads = await Promise.all(tos.map(async (to) => [to, await tx.get(db.doc(`${NOTIFY}/${to}`)), await tx.get(db.doc(`${USER}/${to}`))]));
    const owes = (x) => (x?.plan?.data?.messageIds || []).includes(id);
    for (const k of kids.docs) if (sameChat(k.data())) tx.update(db.doc(`${MESSAGE}/${k.id}`), { parentId: msg.parentId ?? null });
    for (const [to, notifySnap, userSnap] of reads) {
      const nd = notifySnap.exists ? coerce(notifySnap.data()) : emptyNotify();
      if (!((nd.notify || []).some((i) => String(i?.messageId) === id) || (nd.digest?.messageIds || []).includes(id) || (nd.pushOutbox || []).some(owes))) continue;
      tx.set(db.doc(`${NOTIFY}/${to}`), forgetMessages(to, nd, new Set([id]), userSnap.exists ? userSnap.data() : null, now), { merge: true });
    }
    tx.delete(ref);
    deleted = true;
  });
  return { deleted };
}

/** Settle one user from live settings/edges vs zenNotify.applied; retries stale outbox. */
export async function settleUid({ db, uid, now = Date.now(), send } = {}) {
  const id = normalizeId(uid);
  const [userSnap, notifySnap, edges] = await Promise.all([db.doc(`${USER}/${id}`).get(), db.doc(`${NOTIFY}/${id}`).get(), loadEdges(db, id)]);
  if (!userSnap.exists) throw fail('not_found', 404);
  const settings = settingsOf(userSnap.data()), notifyDoc = notifySnap.exists ? coerce(notifySnap.data()) : emptyNotify();
  const msgs = await loadMessages(db, pendingMessageIds(notifyDoc)), names = await loadNames(db, msgs.flatMap((m) => [m.from, chatOf(m)]));
  const view = toView({ uid: id, settings: notifyDoc.applied?.settings || settings, edges, notifyDoc, messages: msgs, names });
  const { user, effects, applied } = settleView(view, { settings, edges, applied: notifyDoc.applied }, now);
  // A quiet-day summary for someone with no registered phone has nowhere to go; don't park it in the retry outbox.
  const quietDay = (e) => e?.type === 'present' && e.plan?.data?.kind === 'digest' && !e.plan.data.messageIds?.length;
  const sendable = effects.some(quietDay) && !(await listPushTokens(db, id)).length ? effects.filter((e) => !quietDay(e)) : effects;
  const queued = queuePresents(user, sendable, now), fields = notifyFields(queued.user, applied, now);
  await db.doc(`${NOTIFY}/${id}`).set(fields, { merge: true });
  const addedIds = new Set(queued.added.map((a) => a.id));
  const stale = (queued.user.pushOutbox || []).filter((x) => !addedIds.has(x.id) && now >= Math.max(x.createdAt || 0, x.lastTriedAt || 0) + 90_000);
  const flush = [...queued.added, ...stale];
  if (flush.length) await flushPushes({ db, uid: id, user: { ...queued.user, applied }, entries: flush, send, now });
  return { uid: id, dueAt: fields.dueAt, effects: effects.length, pushed: flush.length, retried: stale.length };
}

/** Cron: settle due zenNotify, route lost kicks (>30s). */
export async function runNotifyCron({ db, now = Date.now(), send } = {}) {
  const due = await db.collection(NOTIFY).where('dueAt', '<=', now).get();
  let settled = 0, routed = 0, retried = 0;
  for (const doc of due.docs) {
    try { const r = await settleUid({ db, uid: doc.id, now, send }); settled += 1; retried += r.retried || 0; }
    catch (e) { console.error('[notify-cron] settle', doc.id, e?.code || e?.message); }
  }
  let routeBudget = CRON_ROUTE_CAP;
  for (const doc of (await db.collection(MESSAGE).where('routedAt', '==', null).get()).docs) {
    if (routeBudget <= 0) break;
    const msg = coerce(doc.data());
    if (waitingLostKick(msg.createdAt, now)) continue;
    routeBudget -= 1;
    try { if ((await routeMessage({ db, messageId: doc.id, callerUid: msg.from, now, send })).routed) routed += 1; }
    catch (e) { console.error('[notify-cron] route', doc.id, e?.code || e?.message); }
  }
  return { settled, routed, retried };
}

export async function handleNotifyRoute(request, { db, auth, send } = {}) {
  try {
    const uid = await bearerUid(request, auth || adminAuth());
    if (!uid) return json({ error: 'unauthorized' }, 401);
    const body = await request.json().catch(() => ({}));
    return json({ ok: true, ...await routeMessage({ db: db || adminDb(), messageId: body?.messageId, callerUid: uid, send }) }, 200);
  } catch (e) { return json({ error: e.code || String(e.message || e) }, e.status || 500); }
}

export async function handleNotifyUnsend(request, { db, auth } = {}) {
  try {
    const uid = await bearerUid(request, auth || adminAuth());
    if (!uid) return json({ error: 'unauthorized' }, 401);
    const body = await request.json().catch(() => ({}));
    return json({ ok: true, ...await unsendMessage({ db: db || adminDb(), messageId: body?.messageId, callerUid: uid }) }, 200);
  } catch (e) { return json({ error: e.code || String(e.message || e) }, e.status || 500); }
}

export async function handleNotifySettle(request, { db, auth, send } = {}) {
  try {
    const uid = await bearerUid(request, auth || adminAuth());
    if (!uid) return json({ error: 'unauthorized' }, 401);
    return json({ ok: true, ...await settleUid({ db: db || adminDb(), uid, send }) }, 200);
  } catch (e) { return json({ error: e.code || String(e.message || e) }, e.status || 500); }
}

export async function handleNotifyCron(request, { secret = process.env.CRON_SECRET, db, run, send } = {}) {
  if (!authorizedCron(request, secret)) return json({ error: 'unauthorized' }, 401);
  try {
    const result = run ? await run() : await runNotifyCron({ db: db || adminDb(), send });
    console.log(`[notify-cron] settled=${result.settled || 0} routed=${result.routed || 0} retried=${result.retried || 0}`);
    return json({ ok: true, ...result }, 200);
  } catch (e) {
    console.error('[notify-cron] failed', e?.code || e?.message || e);
    return json({ ok: false, error: String(e?.code || e?.message || e) }, 500);
  }
}
