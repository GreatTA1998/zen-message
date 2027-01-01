import {
  collection, deleteDoc, deleteField, doc, getDoc, getDocs, onSnapshot, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import { mediaAuth } from '../mediaAuth.js';
import { createStorageMedia, offloadMedia } from '../mediaStorage.js';
import { firebaseAuth, firestoreDb } from './firebase';
import { groupDocs, latestInboundQuery, threadQuery } from './thread.js';
import { hostPost } from './host.js';
import {
  CODES, GROUP, MESSAGE, PROFILE, PUSH, STICKERS, USER, edgeDoc, isGroupId, isReactionValue, isUid, isZenId, messageDoc, normalizeId, profileDoc, pushDoc, settingsDoc, stickerDoc, stickerDocId,
} from './schema.js';
import { READ } from '../unread.js';
import { isMediaRef } from '../mediaRef.js';
import { rememberOwnDrawing } from './ownDrawingsStore.js';
import { cachedGroupMembers } from './inboxGroups.js';
import { noteReplyLater, takeReplyLater } from './replyLater.js';
import { WILL_REPLY_SOON, willReplySoonDocId } from './willReplySoon.js';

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
/** Host call with my ID token and a 10s timeout. */
const host = async (path, body) => hostPost(path, body, await idToken(), { timeoutMs: 10000 });
const settle = async () => { try { await hostPost('/api/notify/settle', {}, await idToken()); } catch { /* kick best-effort */ } };
/** Host auto-accepts the caller's connection to Elton (ID 55) so in-app bug reports land on the first tap. */
export const connectFounder = () => host('/api/feedback/connect', {});
const contactRef = (d, a, b) => doc(d, USER, a, 'contacts', b);
const nameOf = async (d, id) => String((await getDoc(doc(d, PROFILE, id))).data()?.firstName || '').trim().toLowerCase();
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
  return { found: snap.exists(), name: snap.data()?.firstName || '' };
}

const LIVE = ['active', 'pending-out', 'pending-in'];

/**
 * Resolves once my edge to `them` shows the request on this device (Firestore applies a batch locally as soon
 * as it is sent, before the server answers); rejects if the server rejects the write first. A rejection that
 * arrives after the local edge showed up goes to `onLateFailure`, since the caller has already moved on.
 */
function edgeShownLocally(ref, status, sent, onLateFailure) {
  return new Promise((resolve, reject) => {
    let shown = false, stop = () => {};
    const show = () => { if (!shown) { shown = true; stop(); resolve(); } };
    stop = onSnapshot(ref, (snap) => { if (status.includes(snap.data()?.status)) show(); }, () => {});
    sent.then(show, (error) => {
      if (shown) { onLateFailure?.(error); return; }
      stop(); reject(error);
    });
  });
}

/**
 * Sends a contact request. Resolves with the person's Auth uid as soon as the request is on this device.
 * The reads before the write run together, and the same-name check reads the other profiles together.
 */
export async function addContact(code, { onLateFailure } = {}) {
  const me = requireUid(), them = await resolveUid(code), d = db();
  if (!them || them === me) fail('person_not_found');
  const mine = contactRef(d, me, them);
  const [edge, name, contacts] = await Promise.all([
    getDoc(mine), nameOf(d, them), getDocs(collection(d, USER, me, 'contacts')),
  ]);
  const status = edge.data()?.status;
  if (status === 'blocked') fail('blocked');
  if (status === 'pending-in') { await acceptRequest(them); return them; }
  if (LIVE.includes(status)) return them;
  // Same display name already on strip (e.g. Google numeric + Apple letter dual accounts) → no second edge.
  if (name) {
    const others = contacts.docs.filter((e) => e.id !== them && LIVE.includes(e.data()?.status));
    if ((await Promise.all(others.map((e) => nameOf(d, e.id)))).includes(name)) return them;
  }
  const batch = writeBatch(d);
  batch.set(mine, edgeDoc({ status: 'pending-out' }));
  batch.set(contactRef(d, them, me), edgeDoc({ status: 'pending-in' }));
  await edgeShownLocally(mine, ['pending-out'], batch.commit(), onLateFailure);
  return them;
}

export async function acceptRequest(id) {
  const me = requireUid(), them = normalizeId(id), d = db();
  if (!isUid(them)) fail('person_not_found');
  const mine = (await getDoc(contactRef(d, me, them))).data();
  if (mine?.status !== 'pending-in') fail('person_not_found');
  const batch = writeBatch(d);
  batch.set(contactRef(d, me, them), edgeDoc({ status: 'active', notifyAll: mine.notifyAll, readAt: mine.readAt }));
  batch.set(contactRef(d, them, me), edgeDoc({ status: 'active' }));
  await batch.commit();
}

/** Remove chat: drop my own edge to a contact whose account was deleted (rules let the edge owner delete it). */
export async function removeChat(id) {
  const me = requireUid(), them = normalizeId(id);
  await deleteDoc(contactRef(db(), me, them));
}

export async function declineRequest(id) {
  const me = requireUid(), them = normalizeId(id), d = db();
  const batch = writeBatch(d);
  batch.delete(contactRef(d, me, them));
  batch.delete(contactRef(d, them, me));
  await batch.commit();
}

export async function openThread(id) {
  const me = requireUid(), them = normalizeId(id), d = db();
  const ref = contactRef(d, me, them), edge = await getDoc(ref);
  if (!edge.exists() || edge.data().status === 'deleted') return; // rules reject client writes to a deleted edge
  const snaps = await getDocs(latestInboundQuery(d, me, them));
  const latest = Number(snaps.docs[0]?.data()?.createdAt) || 0;
  if (latest > (Number(edge.data().readAt) || 0)) {
    await updateDoc(ref, { readAt: latest });
  }
}

export async function setNotifyAll(id, on) {
  const me = requireUid(), them = normalizeId(id), d = db();
  // Merge-only, no read first: the local snapshot changes in the same tick as the tap, in tap order.
  await updateDoc(contactRef(d, me, them), { notifyAll: on === true }).catch((e) => fail(e.code === 'not-found' ? 'person_not_found' : e.code));
  await settle();
}

export async function setReplyLater(id, on) {
  const me = requireUid(), them = normalizeId(id), d = db();
  noteReplyLater(me, them, on === true);
  const shared = shareWillReplySoon(d, me, them, on === true);
  try {
    await updateDoc(contactRef(d, me, them), { replyLater: on === true });
  } catch (e) {
    if (firebaseAuth()?.currentUser?.uid === me) noteReplyLater(me, them, on !== true);
    await shared.catch(() => {});
    await shareWillReplySoon(d, me, them, on !== true).catch(() => {});
    fail(e.code === 'not-found' ? 'person_not_found' : e.code);
  }
  // The private marker is saved; a failed mirror still rejects so the caller can report it (never silently).
  try {
    await shared;
  } catch (e) {
    if (e && typeof e === 'object') e.markerSaved = true;
    throw e;
  }
}

/** Sending a message to a person or a group clears that chat's reply-later marker. */
export async function clearReplyLaterOnSend(id) {
  const me = requireUid(), them = normalizeId(id);
  if (!takeReplyLater(me, them)) return;
  const shared = shareWillReplySoon(db(), me, them, false);
  try {
    await updateDoc(contactRef(db(), me, them), { replyLater: false });
  } catch (e) {
    if (firebaseAuth()?.currentUser?.uid === me) noteReplyLater(me, them, true);
    await shared.catch(() => {});
    await shareWillReplySoon(db(), me, them, true).catch(() => {});
    throw e;
  }
  await shared.catch((e) => console.warn('[will-reply-soon] clear on send', e?.code || e));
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
export const setSummaryInterval = (intervalDays, anchorDate) => patchSettings({ intervalDays, anchorDate });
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

const permissionDenied = (error) => error?.code === 'permission-denied' || error?.code === 'firestore/permission-denied';

export async function sendMessage(item) {
  const me = requireUid(), d = db();
  const ref = doc(d, MESSAGE, item.id);
  const alreadySent = (existing) => {
    if (!existing.exists()) return false;
    if (isMediaRef(existing.data()?.sticker)) rememberOwnDrawing(me, existing.data().sticker, ensureShelfSticker).catch(() => {});
    return true;
  };
  // Only retries need a read up front; Firestore rules reject overwriting a message that was already sent.
  if ((item.attempts > 0 || item.restored) && alreadySent(await getDoc(ref))) return;
  const uploaded = await offloadMedia(
    { clientId: item.id, body: item.body, photo: item.photo, sticker: item.sticker, file: item.file, intent: item.intent },
    { put: (id, data) => media().put(id, data), putFile: (id, f) => media().putFile(id, f) },
  );
  const group = isGroupId(item.contactId);
  const readMembers = async () => (await getDoc(doc(d, GROUP, normalizeId(item.contactId)))).data()?.members;
  const cached = group ? cachedGroupMembers(me, normalizeId(item.contactId)) : undefined;
  let usedCache = Array.isArray(cached) && cached.length > 0;
  const members = group ? (usedCache ? cached : await readMembers()) : undefined;
  const fields = {
    from: me,
    to: item.contactId,
    body: uploaded.body,
    photo: uploaded.photo,
    sticker: uploaded.sticker,
    file: uploaded.file,
    intent: item.intent,
    receiveBy: item.releaseAt ?? null,
    createdAt: item.createdAt,
    parentId: item.parentId,
  };
  let data = messageDoc({ ...fields, members });
  if (!data && usedCache) {
    usedCache = false;
    data = messageDoc({ ...fields, members: await readMembers() });
  }
  if (!data) fail('message_invalid');
  const sentAlready = async (error) => {
    try { return alreadySent(await getDoc(ref)); }
    catch (readError) {
      // An unavailable read stays retryable, since the message may already have been stored.
      if (permissionDenied(readError)) throw error;
      throw readError;
    }
  };
  try {
    await setDoc(ref, { ...data, sentAt: serverTimestamp() });
  } catch (error) {
    if (!permissionDenied(error)) throw error;
    if (await sentAlready(error)) return;
    if (!usedCache) throw error;
    // Someone in the cached roster may have left the group: try once with the current members.
    const fresh = messageDoc({ ...fields, members: await readMembers() });
    if (!fresh || JSON.stringify(fresh.members) === JSON.stringify(data.members)) throw error;
    data = fresh;
    try {
      await setDoc(ref, { ...data, sentAt: serverTimestamp() });
    } catch (retryError) {
      if (permissionDenied(retryError) && await sentAlready(retryError)) return;
      throw retryError;
    }
  }
  if (isMediaRef(data.sticker)) rememberOwnDrawing(me, data.sticker, ensureShelfSticker).catch(() => {});
  markRead({ [normalizeId(item.contactId)]: Math.max(Date.now(), Number(item.createdAt) || 0) }).catch((e) => console.warn('[read] send', e));
  // The message is durable now. Notify in the background; cron routes anything this misses.
  void (async () => {
    try { await hostPost('/api/notify/route', { messageId: item.id }, await idToken()); } catch { /* cron retries */ }
  })();
}

/** Merge chat lastRead times into my read-state doc (all my devices listen to it). */
export const markRead = (at) => setDoc(doc(db(), READ, requireUid()), { at }, { merge: true });

/** Host creates a group ({name, add}) or adds members ({groupId, add}); returns {groupId}. */
export const saveGroup = (body) => host('/api/groups', body);

/** Block (or unblock) a person through the host: they can no longer message you or send requests, and their chat leaves your strip. */
export const blockPerson = (id, blocked = true) => host('/api/block', { peer: normalizeId(id), blocked });

/** Leave a group: you are off its member list and it leaves your strip. */
export const leaveGroup = (id) => host('/api/groups', { groupId: normalizeId(id), leave: true });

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
export const deleteMessage = (id) => host('/api/notify/unsend', { messageId: id });

export async function registerPushToken(t) {
  const me = requireUid();
  if (typeof t !== 'string' || !t.trim()) return;
  await setDoc(doc(db(), PUSH, t.trim()), { ...pushDoc(me), updatedAt: serverTimestamp() });
}

export async function unregisterPushToken(t) {
  if (typeof t !== 'string' || !t.trim()) return;
  await deleteDoc(doc(db(), PUSH, t.trim()));
}

/** Save a drawing mediaRef into the current user's personal cross-chat sticker shelf. */
export async function saveSticker(ref, createdAt = Date.now()) {
  const me = requireUid();
  const id = stickerDocId(ref);
  const payload = stickerDoc({ ref, createdAt });
  if (!id || !payload) fail('sticker_invalid');
  await setDoc(doc(db(), USER, me, STICKERS, id), payload);
}

/** Backfill: put an own drawing on the shelf unless it is already there (keeps its saved time and order). */
export async function ensureShelfSticker(ref, createdAt) {
  const me = requireUid();
  const id = stickerDocId(ref);
  if (!id || !stickerDoc({ ref })) fail('sticker_invalid');
  if ((await getDoc(doc(db(), USER, me, STICKERS, id))).exists()) return;
  await saveSticker(ref, createdAt);
}

/** Remove a drawing mediaRef from the current user's personal sticker shelf. */
export async function removeSticker(ref) {
  const me = requireUid();
  const id = stickerDocId(ref);
  if (!id) fail('sticker_invalid');
  await deleteDoc(doc(db(), USER, me, STICKERS, id));
}

/** Set, switch, or clear the current user's reaction on a message (emoji or drawing mediaRef). */
export async function toggleReaction(messageId, value, currentValue = null) {
  const me = requireUid();
  if (!messageId || !isReactionValue(value)) fail('reaction_invalid');
  const next = currentValue === value ? deleteField() : value;
  await updateDoc(doc(db(), MESSAGE, messageId), { [`reactions.${me}`]: next });
}

/**
 * Mirror my reply-later marker into the chat's shared "Will reply soon" doc, which the other people can read.
 * Best effort: the private marker above is the source of truth, and a failed mirror never fails the action.
 */
async function shareWillReplySoon(d, me, chat, on) {
  const key = willReplySoonDocId(me, chat);
  if (!key) return;
  const ref = doc(d, WILL_REPLY_SOON, key);
  try {
    if (on) await setDoc(ref, { soon: { [me]: serverTimestamp() } }, { merge: true });
    else await updateDoc(ref, { ['soon.' + me]: deleteField() });
  } catch (e) {
    if (!on && e?.code === 'not-found') return; // nothing shared yet, so nothing to clear
    console.warn('[will-reply-soon] share', e?.code || e);
    throw e;
  }
}

/**
 * Bring the shared signal in line with my private marker for one chat (marks made before this feature, or
 * cleared by an older client). `markedAt` is the shared timestamp already stored for me, if any.
 */
export async function syncWillReplySoon(id, marked, sharedOn) {
  const me = requireUid(), them = normalizeId(id);
  if ((marked === true) === (sharedOn === true)) return;
  await shareWillReplySoon(db(), me, them, marked === true);
}
