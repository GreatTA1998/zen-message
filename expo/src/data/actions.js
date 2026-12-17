import {
  collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import { mediaAuth } from '../mediaAuth.js';
import { createStorageMedia, offloadMedia } from '../mediaStorage.js';
import { firebaseAuth, firestoreDb } from './firebase';
import { groupDocs, latestInboundQuery, threadQuery } from './thread.js';
import { hostPost } from './host.js';
import {
  CODES, GROUP, MESSAGE, PROFILE, PUSH, USER, edgeDoc, isGroupId, isUid, isZenId, messageDoc, normalizeId, profileDoc, pushDoc, settingsDoc,
} from './schema.js';
import { READ } from '../unread.js';

const fail = (code) => { const e = new Error(code); e.code = code; throw e; };
const db = () => { const d = firestoreDb(); if (!d) fail('unavailable'); return d; };
const requireUid = () => {
  const uid = firebaseAuth()?.currentUser?.uid;
  if (!uid || !isUid(uid)) fail('unauthenticated');
  return uid;
};
const idToken = async () => {
  const user = firebaseAuth()?.currentUser;
  if (!user) fail('unauthenticated');
  return user.getIdToken();
};
const settle = async () => { try { await hostPost('/api/notify/settle', {}, await idToken()); } catch { /* kick best-effort */ } };
/** Host auto-accepts the caller's connection to Elton (ID 55) so in-app bug reports land on the first tap. */
export const connectFounder = async () => hostPost('/api/feedback/connect', {}, await idToken(), { timeoutMs: 10000 });
const media = () => createStorageMedia({ auth: mediaAuth });

/** Profile id first; else zenCodes/{numeric} → Auth uid (edges/messages stay on Auth uid). */
export async function resolveUid(code) {
  const id = normalizeId(code);
  if (!isUid(id)) return null;
  const d = db();
  if ((await getDoc(doc(d, PROFILE, id))).exists()) return id;
  if (!isZenId(id)) return null;
  const alias = await getDoc(doc(d, CODES, id));
  const uid = alias.exists() ? normalizeId(alias.data()?.uid) : '';
  return isUid(uid) ? uid : null;
}

export async function lookup(code) {
  const me = firebaseAuth()?.currentUser?.uid, them = await resolveUid(code);
  if (!them || them === me) return { found: false, name: '' };
  const snap = await getDoc(doc(db(), PROFILE, them));
  return snap.exists() ? { found: true, name: snap.data().firstName || '' } : { found: false, name: '' };
}

export async function addContact(code) {
  const me = requireUid(), them = await resolveUid(code), d = db();
  if (!them || them === me) fail('person_not_found');
  const mine = await getDoc(doc(d, USER, me, 'contacts', them));
  if (mine.exists() && mine.data().status === 'blocked') fail('blocked');
  if (mine.exists() && mine.data().status === 'pending-in') return acceptRequest(them);
  if (mine.exists() && (mine.data().status === 'active' || mine.data().status === 'pending-out')) return;
  // Same display name already on strip (e.g. Google numeric + Apple letter dual accounts) → no second edge.
  const name = String((await getDoc(doc(d, PROFILE, them))).data()?.firstName || '').trim().toLowerCase();
  if (name) {
    const edges = await getDocs(collection(d, USER, me, 'contacts'));
    for (const e of edges.docs) {
      if (e.id === them) continue;
      const st = e.data()?.status;
      if (st !== 'active' && st !== 'pending-out' && st !== 'pending-in') continue;
      const peer = String((await getDoc(doc(d, PROFILE, e.id))).data()?.firstName || '').trim().toLowerCase();
      if (peer === name) return;
    }
  }
  const batch = writeBatch(d);
  batch.set(doc(d, USER, me, 'contacts', them), edgeDoc({ status: 'pending-out' }));
  batch.set(doc(d, USER, them, 'contacts', me), edgeDoc({ status: 'pending-in' }));
  await batch.commit();
}

export async function acceptRequest(id) {
  const me = requireUid(), them = normalizeId(id), d = db();
  if (!isUid(them)) fail('person_not_found');
  const mine = await getDoc(doc(d, USER, me, 'contacts', them));
  if (!mine.exists() || mine.data().status !== 'pending-in') fail('person_not_found');
  const batch = writeBatch(d);
  batch.set(doc(d, USER, me, 'contacts', them), edgeDoc({ status: 'active', notifyAll: mine.data().notifyAll, readAt: mine.data().readAt }));
  batch.set(doc(d, USER, them, 'contacts', me), edgeDoc({ status: 'active' }));
  await batch.commit();
}

export async function declineRequest(id) {
  const me = requireUid(), them = normalizeId(id), d = db();
  const batch = writeBatch(d);
  batch.delete(doc(d, USER, me, 'contacts', them));
  batch.delete(doc(d, USER, them, 'contacts', me));
  await batch.commit();
}

export async function openThread(id) {
  const me = requireUid(), them = normalizeId(id), d = db();
  const edgeRef = doc(d, USER, me, 'contacts', them);
  const edge = await getDoc(edgeRef);
  if (!edge.exists()) return;
  const snaps = await getDocs(latestInboundQuery(d, me, them));
  const latest = Number(snaps.docs[0]?.data()?.createdAt) || 0;
  if (latest > (Number(edge.data().readAt) || 0)) {
    await setDoc(edgeRef, edgeDoc({ status: edge.data().status, notifyAll: edge.data().notifyAll, readAt: latest }));
  }
}

export async function setNotifyAll(id, on) {
  const me = requireUid(), them = normalizeId(id), d = db();
  const edgeRef = doc(d, USER, me, 'contacts', them);
  // Merge-only, no read first: the local snapshot changes in the same tick as the tap, in tap order.
  await updateDoc(edgeRef, { notifyAll: on === true }).catch((e) => fail(e.code === 'not-found' ? 'person_not_found' : e.code));
  await settle();
}

/** Merge-only writes — avoids read/modify/write races (e.g. syncOffset clobbering setSchedule). */
async function patchSettings(patch) {
  const me = requireUid(), ref = doc(db(), USER, me);
  const safe = settingsDoc({ mode: 'batched', dayHour: 19, dayMinute: 0, offsetMinutes: 0, onboarded: false, ...patch });
  await setDoc(ref, Object.fromEntries(Object.keys(patch).map((k) => [k, safe[k]])), { merge: true });
  await settle();
}

export const setMode = (mode) => patchSettings({ mode });
export const setSchedule = (dayHour, dayMinute) => patchSettings({ dayHour, dayMinute });
export const syncOffset = () => patchSettings({ offsetMinutes: new Date().getTimezoneOffset() });

async function patchProfile(patch) {
  const ref = doc(db(), PROFILE, requireUid());
  await setDoc(ref, profileDoc({ ...(await getDoc(ref)).data(), ...patch }));
}

export async function saveNickname(name) {
  await patchProfile({ firstName: String(name || '').trim().split(/\s+/)[0] || '' });
  await patchSettings({ onboarded: true });
}

/** Profile photo: a fresh Storage object per upload (peers' cached URLs never go stale), or null to remove it. */
export const saveAvatar = async (photo) => patchProfile({ avatar: photo ? await media().put('avatar-' + Date.now(), photo) : null });

export async function sendMessage(item) {
  const me = requireUid(), d = db();
  const existing = await getDoc(doc(d, MESSAGE, item.id));
  if (existing.exists()) return;
  const uploaded = await offloadMedia(
    { clientId: item.id, body: item.body, photo: item.photo, sticker: item.sticker, intent: item.intent },
    { put: (id, data) => media().put(id, data) },
  );
  const members = isGroupId(item.contactId) ? (await getDoc(doc(d, GROUP, normalizeId(item.contactId)))).data()?.members : undefined;
  const data = messageDoc({
    from: me,
    to: item.contactId,
    members,
    body: uploaded.body,
    photo: uploaded.photo,
    sticker: uploaded.sticker,
    intent: item.intent,
    receiveBy: item.releaseAt ?? null,
    createdAt: item.createdAt,
    parentId: item.parentId,
  });
  if (!data) fail('message_invalid');
  await setDoc(doc(d, MESSAGE, item.id), { ...data, sentAt: serverTimestamp() });
  markRead({ [normalizeId(item.contactId)]: Math.max(Date.now(), Number(item.createdAt) || 0) }).catch((e) => console.warn('[read] send', e));
  try { await hostPost('/api/notify/route', { messageId: item.id }, await idToken()); } catch { /* cron retries */ }
}

/** Merge chat lastRead times into my read-state doc (all my devices listen to it). */
export const markRead = (at) => setDoc(doc(db(), READ, requireUid()), { at }, { merge: true });

/** Host creates a group ({name, add}) or adds members ({groupId, add}); returns {groupId}. */
export const saveGroup = async (body) => hostPost('/api/groups', body, await idToken(), { timeoutMs: 10000 });

/** Block (or unblock) a person through the host: they can no longer message you or send requests, and their chat leaves your strip. */
export const blockPerson = async (id, blocked = true) => hostPost('/api/block', { peer: normalizeId(id), blocked }, await idToken(), { timeoutMs: 10000 });

/** Leave a group: you are off its member list and it leaves your strip. */
export const leaveGroup = async (id) => hostPost('/api/groups', { groupId: normalizeId(id), leave: true }, await idToken(), { timeoutMs: 10000 });

/** The last few lines of a chat (newest last) for a report: "me:" for yours, the sender's ID for theirs; photos and drawings as a tag. */
export async function recentContext(id, count = 6) {
  const me = requireUid();
  return (await (isGroupId(normalizeId(id)) ? groupDocs(db(), me, normalizeId(id)) : getDocs(threadQuery(db(), me, normalizeId(id))))).docs.slice(0, count).reverse().map((s) => {
    const m = s.data();
    return `${m.from === me ? 'me' : m.from}: ${String(m.body || (m.photo ? '[photo]' : m.sticker ? '[drawing]' : '')).slice(0, 200)}`;
  });
}

/** Sender-only (rules): body changes in place, nothing marks it as edited. A still-pending summary reads the new body when it is built. */
export async function editMessage(id, body) {
  requireUid();
  const text = String(body ?? '').trim().slice(0, 8000);
  if (!text) fail('message_invalid');
  await updateDoc(doc(db(), MESSAGE, id), { body: text });
}

/** Sender-only hard delete via the host (it also clears the recipient's pending notify/summary and moves replies up one level). */
export const deleteMessage = async (id) => hostPost('/api/notify/unsend', { messageId: id }, await idToken(), { timeoutMs: 10000 });

export async function registerPushToken(t) {
  const me = requireUid();
  if (typeof t !== 'string' || !t.trim()) return;
  await setDoc(doc(db(), PUSH, t.trim()), { ...pushDoc(me), updatedAt: serverTimestamp() });
}

export async function unregisterPushToken(t) {
  if (typeof t !== 'string' || !t.trim()) return;
  await deleteDoc(doc(db(), PUSH, t.trim()));
}
