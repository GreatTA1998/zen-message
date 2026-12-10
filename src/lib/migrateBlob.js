/**
 * One-shot blob → Firestore-direct migration (realtime-delivery-architecture.md §7).
 * Pure plan + admin apply. Sessions are dropped. Writes zenMeta/cutover first.
 */
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  PROFILE, USER, MESSAGE, PUSH, STATUSES, wireIntent, normalizeId, isUid,
  profileDoc, settingsDoc, edgeDoc,
} from '../../expo/src/data/schema.js';
import { isMediaRef } from '../../expo/src/mediaRef.js';
import { messageMedia } from '../../expo/src/delivery.js';
import { EXPO_PUSH_URL, pushMessage, sendExpoPushes } from '../../expo/src/expoPush.js';

const META = 'zenMeta', NOTIFY = 'zenNotify', IDENTITY = 'zenIdentities', REPORT = 'zenReports';
const CUTOVER = `${META}/cutover`;
/** Prefer a Storage ref; otherwise keep a validated legacy data-URI (historical inline media). */
const mediaOf = (...vals) => {
  for (const v of vals) { const ref = isMediaRef(v) ? v : null; if (ref) return ref; }
  for (const v of vals) { const inline = messageMedia(v); if (inline) return inline; }
  return null;
};
const idKey = (i) => (i?.provider && i?.subject ? `${i.provider}:${i.subject}` : null);
const identitiesOf = (u) => {
  const keys = new Set([idKey(u), ...(u.identities || []).map(idKey)].filter(Boolean));
  if (u.email) keys.add(`email:${String(u.email).trim().toLowerCase()}`);
  return [...keys];
};

/** Merge one message's mailbox copies into a single zenMessages doc (id = clientId).
 *  → { doc } | { drop: { id, reason } }. Never silently omits contentful messages. */
export function mergeMessage(id, copies) {
  const out = copies.find((c) => c.msg.direction === 'out');
  const inn = copies.find((c) => c.msg.direction === 'in');
  const primary = out || inn || copies[0];
  const m = primary.msg;
  const from = normalizeId(out ? primary.owner : (inn ? inn.msg.contactId : primary.owner));
  const to = normalizeId(out ? out.msg.contactId : (inn ? inn.owner : m.contactId));
  // Historical peers may be deleted or predate current id rules; still migrate the doc.
  if (!from || !to || from === to) return { drop: { id: String(id), reason: 'bad_ids' } };
  const intent = wireIntent(m.intent) || 'anytime';
  const createdAt = typeof m.createdAt === 'number' ? m.createdAt : Date.now();
  const receiveBy = [inn?.msg.releaseAt, out?.msg.releaseAt, m.releaseAt].find((v) => typeof v === 'number') ?? null;
  const sticker = mediaOf(out?.msg.sticker, inn?.msg.sticker, m.sticker);
  const photo = sticker ? null : mediaOf(out?.msg.photo, inn?.msg.photo, m.photo);
  const body = typeof m.body === 'string' ? m.body.trim().slice(0, 8000) : '';
  if (!body && !photo && !sticker) return { drop: { id: String(id), reason: 'empty' } };
  const inlineMedia = [photo, sticker].some((v) => typeof v === 'string' && v.startsWith('data:'));
  return {
    doc: {
      id: String(id),
      fields: {
        from, to, members: [from, to], body, intent, receiveBy, createdAt,
        sentAt: Timestamp.fromMillis(createdAt),
        routedAt: Timestamp.fromMillis(createdAt), // already delivered under the blob; cron must not re-route
        ...(photo ? { photo } : {}),
        ...(sticker ? { sticker } : {}),
      },
      inlineMedia,
    },
  };
}

/** → plan docs + per-user count check. Throws if any user's message count differs. */
export function planBlob(state) {
  const users = state?.users || {};
  const profiles = [], settings = [], edges = [], identities = [], pushes = [], notifies = [], reports = [];
  const byId = new Map();
  const expected = {};

  for (const u of Object.values(users)) {
    const uid = normalizeId(u.id);
    if (!isUid(uid)) continue;
    expected[uid] = (u.messages || []).length;
    profiles.push({ path: `${PROFILE}/${uid}`, fields: profileDoc(u) });
    settings.push({ path: `${USER}/${uid}`, fields: settingsDoc(u) });
    for (const c of u.contacts || []) {
      const peer = normalizeId(c.id);
      const edge = edgeDoc({
        status: STATUSES.includes(c.status) ? c.status : (c.status ? null : 'active'),
        ...(c.notifyAll !== undefined ? { notifyAll: c.notifyAll === true } : {}),
        ...(c.readAt !== undefined ? { readAt: typeof c.readAt === 'number' ? c.readAt : null } : {}),
      });
      if (edge && isUid(peer) && peer !== uid) edges.push({ path: `${USER}/${uid}/contacts/${peer}`, fields: edge });
    }
    for (const key of identitiesOf(u)) identities.push({ path: `${IDENTITY}/${key}`, fields: { uid } });
    if (u.pushToken) pushes.push({ path: `${PUSH}/${u.pushToken}`, fields: { uid, updatedAt: FieldValue.serverTimestamp() } });
    const readAt = Object.fromEntries((u.contacts || []).filter((c) => typeof c.readAt === 'number').map((c) => [normalizeId(c.id), c.readAt]));
    const dueAt = u.digest && !u.digest.presented && Number.isFinite(u.digest.at) ? u.digest.at : null;
    notifies.push({
      path: `${NOTIFY}/${uid}`,
      fields: {
        notify: Array.isArray(u.notify) ? u.notify : [],
        digest: u.digest ?? null,
        pushOutbox: Array.isArray(u.pushOutbox) ? u.pushOutbox : [],
        applied: { settings: settingsDoc(u), readAt },
        dueAt,
      },
    });
    for (const msg of u.messages || []) {
      if (!msg?.id) continue;
      const list = byId.get(msg.id) || [];
      list.push({ owner: uid, msg });
      byId.set(msg.id, list);
    }
  }

  const messages = [], drops = [];
  let inlineMedia = 0;
  for (const [id, copies] of byId) {
    const result = mergeMessage(id, copies);
    if (result.drop) { drops.push(result.drop); continue; }
    if (result.doc.inlineMedia) inlineMedia += 1;
    messages.push(result.doc);
  }

  const actual = Object.fromEntries(Object.keys(expected).map((uid) => [uid, 0]));
  for (const m of messages) for (const uid of m.fields.members) if (uid in actual) actual[uid] += 1;
  const mismatches = Object.keys(expected).filter((uid) => expected[uid] !== actual[uid]).map((uid) => ({ uid, expected: expected[uid], actual: actual[uid] }));
  if (mismatches.length || drops.length) {
    const err = new Error(drops.length ? `message_drops:${drops.map((d) => d.id).join(',')}` : `message_count_mismatch:${mismatches.map((m) => m.uid).join(',')}`);
    err.code = drops.length ? 'message_drops' : 'message_count_mismatch';
    err.mismatches = mismatches;
    err.drops = drops;
    throw err;
  }

  for (const r of state?.reports || []) {
    reports.push({
      fields: {
        reporterId: normalizeId(r.reporterId),
        reportedId: normalizeId(r.reportedId),
        messageId: String(r.messageId || ''),
        ...(r.at != null ? { at: r.at } : {}),
      },
      id: r.id,
    });
  }

  return {
    profiles, settings, edges, identities, pushes, messages, notifies, reports,
    summary: {
      users: settings.length, messages: messages.length, edges: edges.length,
      identities: identities.length, pushes: pushes.length, reports: reports.length,
      sessionsDropped: Object.keys(state?.sessions || {}).length,
      inlineMedia,
    },
  };
}

const commitBatch = async (db, writes) => {
  let batch = db.batch(), n = 0;
  for (const w of writes) {
    batch.set(w.ref, w.fields, { merge: true });
    if (++n >= 400) { await batch.commit(); batch = db.batch(); n = 0; }
  }
  if (n) await batch.commit();
};

/** Stamp cutover (stops old cron). Idempotent. */
export async function writeCutover(db, { at = FieldValue.serverTimestamp() } = {}) {
  await db.doc(CUTOVER).set({ at }, { merge: true });
}

/** Idempotent apply of a plan's user/message docs (cutover is separate). No-op when dryRun. */
export async function applyPlan(db, plan, { dryRun = true } = {}) {
  if (dryRun) return { ...plan.summary, dryRun: true, cutover: false };
  const writes = [];
  for (const row of [...plan.profiles, ...plan.settings, ...plan.edges, ...plan.identities, ...plan.pushes, ...plan.notifies]) {
    writes.push({ ref: db.doc(row.path), fields: row.fields });
  }
  for (const m of plan.messages) writes.push({ ref: db.doc(`${MESSAGE}/${m.id}`), fields: m.fields });
  for (const r of plan.reports) {
    writes.push({ ref: r.id ? db.doc(`${REPORT}/${r.id}`) : db.collection(REPORT).doc(), fields: r.fields });
  }
  await commitBatch(db, writes);
  return { ...plan.summary, dryRun: false, writes: writes.length };
}

const UPDATE_BODY = 'Zen Message updated. Close and reopen the app.';

/** One push per token. Tokens themselves are never logged. */
export async function notifyCutover(tokens, { dryRun = true, fetchImpl = fetch, endpoint = EXPO_PUSH_URL } = {}) {
  const list = [...new Set((tokens || []).filter((t) => typeof t === 'string' && t))];
  if (dryRun) return { dryRun: true, tokens: list.length, sent: 0 };
  const messages = list.map((to) => pushMessage(to, { title: 'Zen Message', body: UPDATE_BODY, quiet: false, data: { kind: 'cutover' } }));
  const result = await sendExpoPushes(messages, fetchImpl, endpoint);
  return { dryRun: false, tokens: list.length, sent: result.sent, ok: result.ok };
}

export { CUTOVER, UPDATE_BODY };
