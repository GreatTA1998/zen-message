import { useEffect, useRef, useState } from 'react';
import {
  collection, getDocs, limit, onSnapshot, orderBy, query, startAfter, where,
} from 'firebase/firestore';
import { MESSAGE, isGroupId } from './schema.js';
import { firestoreDb } from './firebase';
import { loadCache, saveCache } from '../session.js';

export const THREAD_PAGE = 10;

/** One chat: caller is a member, and both ends are this pair. Desc + limit, never offset. `count` is the live listener's reach: the newest 10, widened to every loaded message once older pages are in. */
export function threadQuery(db, uid, peer, cursor, count = THREAD_PAGE) {
  if (isGroupId(peer)) return groupQuery(db, uid, peer, cursor, count);
  const base = query(
    collection(db, MESSAGE),
    where('members', 'array-contains', uid),
    where('from', 'in', [uid, peer]),
    where('to', 'in', [uid, peer]),
    orderBy('createdAt', 'desc'),
    limit(count),
  );
  return cursor ? query(
    collection(db, MESSAGE),
    where('members', 'array-contains', uid),
    where('from', 'in', [uid, peer]),
    where('to', 'in', [uid, peer]),
    orderBy('createdAt', 'desc'),
    startAfter(cursor),
    limit(THREAD_PAGE),
  ) : base;
}

/** A group chat is every message to the group, whoever spoke. By group id, so a member added later (or left out of a
 *  stale snapshot) still sees earlier messages; rules let current group members list by `to`. */
function groupThreadQuery(db, uid, group, cursor, count, legacy) {
  const own = legacy ? [where('members', 'array-contains', uid)] : [];
  return cursor ? query(
    collection(db, MESSAGE),
    ...own,
    where('to', '==', group),
    orderBy('createdAt', 'desc'),
    startAfter(cursor),
    limit(THREAD_PAGE),
  ) : query(
    collection(db, MESSAGE),
    ...own,
    where('to', '==', group),
    orderBy('createdAt', 'desc'),
    limit(count),
  );
}

// Until the rules allowing group reads by `to` are deployed, that query is denied: fall back to the members-snapshot query.

export const UNREAD_WINDOW = 100; // newest messages per chat kept for unread counts
/** Newest messages in a chat for unread halos and counts. For a group that is its newest message by anyone (mine reads as seen). */
const legacyGroups = new Set();
export const groupQuery = (db, uid, group, cursor, count) => groupThreadQuery(db, uid, group, cursor, count, legacyGroups.has(group));
const denied = (e) => e?.code === 'permission-denied' || e?.code === 'failed-precondition';
export async function groupDocs(db, uid, group, cursor) {
  try { return await getDocs(groupQuery(db, uid, group, cursor)); } catch (e) {
    if (!denied(e) || legacyGroups.has(group)) throw e;
    legacyGroups.add(group);
    return getDocs(groupQuery(db, uid, group, cursor));
  }
}

export function latestInboundQuery(db, uid, peer) {
  if (isGroupId(peer)) {
    return query(
      collection(db, MESSAGE),
      where('members', 'array-contains', uid),
      where('to', '==', peer),
      orderBy('createdAt', 'desc'),
      limit(UNREAD_WINDOW),
    );
  }
  return query(
    collection(db, MESSAGE),
    where('members', 'array-contains', uid),
    where('from', '==', peer),
    where('to', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(UNREAD_WINDOW),
  );
}

/** `local`: a write of ours the server has not confirmed yet (sent offline); the outbox shows its real status. */
export const row = (d) => ({ id: d.id, ...d.data(), ...(d.metadata?.hasPendingWrites ? { local: true } : {}) });
const byTime = (a, b) => (a.createdAt - b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Upsert by id. Ids that leave the live window stay, so a page and the listener cannot open a hole. */
export function mergeThread(prev, rows) {
  const map = new Map((prev || []).map((m) => [m.id, m]));
  for (const item of rows || []) map.set(item.id, item);
  return [...map.values()].sort(byTime);
}

/** Ids deleted at the source. A full window also reports docs pushed out by newer ones as removed; those are older than everything still in the window. */
export function deletedIds(changes, rows, limit = THREAD_PAGE) {
  const oldest = rows.length >= limit ? rows[rows.length - 1].createdAt : -Infinity;
  return changes.filter((c) => c.type === 'removed' && !(Number(c.doc.data().createdAt) < oldest)).map((c) => c.doc.id);
}

/** How many newest messages the live listener covers: the newest page, or everything loaded so far. */
export const liveCount = (loaded) => Math.max(THREAD_PAGE, loaded || 0);

/** The sender's own edit (data) or delete (null), applied at once. */
export function patchThread(messages, id, data) {
  return data ? messages.map((m) => (m.id === id ? { ...m, ...data } : m)) : messages.filter((m) => m.id !== id);
}

const blank = { messages: [], cursor: null, more: false, paged: false };
const last = (docs) => docs[docs.length - 1] ?? null;

/** A chat's state after one listener snapshot, or null to ignore it. `fresh` marks the first server (not cache) answer since the listener opened: it is the truth for its window, so saved rows it no longer has (deleted while away) go, and a full window sharing no row with what we had starts over (a gap). Only server answers set the paging cursor. */
export function applySnapshot(cur = blank, rows, { count = THREAD_PAGE, cached = false, fresh = false, gone = [], cursor = null } = {}) {
  if (cached && !cur.messages.length && rows.length < THREAD_PAGE) return null; // a partial local hit (e.g. the unread-halo doc), not this chat's page
  const full = rows.length === count, oldest = full ? rows[rows.length - 1].createdAt : -Infinity, ids = new Set(rows.map((m) => m.id));
  const base = !fresh ? cur : full && !cur.messages.some((m) => m.id === rows[rows.length - 1].id) ? blank
    : { ...cur, messages: cur.messages.filter((m) => m.createdAt < oldest || ids.has(m.id)) };
  return {
    ...base,
    messages: mergeThread(base.messages.filter((m) => !gone.includes(m.id)), rows),
    cursor: base.cursor ?? (cached ? null : cursor),
    more: base.paged ? base.more : full,
  };
}

/** What a cold start saves per chat: its newest page, minus server-only fields that do not survive JSON. */
const set = (store, bump, k, next) => { store.current[k] = next; saveCache('thread.' + k, savedPage(next.messages)); bump((n) => n + 1); };

export const savedPage = (messages) => messages.filter((m) => !m.local).slice(-THREAD_PAGE).map(({ sentAt, ...m }) => m);

/** The live listener behind useThread; returns its unsubscribe. store is useThread's per-chat cache. */
export function watchThread(db, uid, peer, key, count, store, bump) {
  let first = true, held = null, wait = null;
  const show = (snap, cached) => {
    held = null;
    const fresh = first && !cached;
    const next = applySnapshot(store.current[key], snap.docs.map(row), { count, cached, fresh, gone: deletedIds(snap.docChanges(), snap.docs.map(row), count), cursor: last(snap.docs) });
    if (!next) return;
    if (!cached) first = false;
    set(store, bump, key, next);
  };
  // Metadata changes too: a server answer identical to the cache (e.g. a 1-message group the unread halo cached) is otherwise never delivered.
  let stop;
  const listen = () => onSnapshot(threadQuery(db, uid, peer, undefined, count), { includeMetadataChanges: true }, (snap) => {
    clearTimeout(wait);
    // A partial local hit (e.g. the unread-halo doc) waits for the server; offline the server never answers, so held rows show after 1.5 s.
    if (snap.metadata.fromCache && !(store.current[key]?.messages.length) && snap.docs.length < THREAD_PAGE) { held = snap; wait = setTimeout(() => held && show(held, false), 1500); return; }
    show(snap, snap.metadata.fromCache);
  }, (e) => {
    if (!isGroupId(peer) || !denied(e) || legacyGroups.has(peer)) return console.warn(e);
    legacyGroups.add(peer); // rules for group reads by `to` not deployed yet
    stop = listen();
  });
  stop = listen();
  return () => { stop(); clearTimeout(wait); };
}

/** Per-chat cache: a switch renders the picked chat's rows on its first frame (no stale or empty flash) and keeps its pages. */
export function useThread(uid, peer) {
  const db = firestoreDb(), store = useRef({}), loading = useRef(false), [, bump] = useState(0);
  // Older pages loaded by loadOlder sit outside the newest-10 listener, so the listener widens to cover every loaded message.
  const [reach, setReach] = useState({ key: '', count: THREAD_PAGE });
  const key = db && uid && peer ? uid + '/' + peer : '';
  const count = reach.key === key ? reach.count : THREAD_PAGE;

  // Cold start: the chat's last saved page renders before the listener's first answer.
  useEffect(() => {
    if (key && !store.current[key]) loadCache('thread.' + key).then((rows) => { if (Array.isArray(rows) && rows.length && !store.current[key]) { store.current[key] = { ...blank, messages: rows }; bump((n) => n + 1); } });
  }, [key]);

  useEffect(() => (key ? watchThread(db, uid, peer, key, count, store, bump) : undefined), [db, uid, peer, key, count]);

  const loadOlder = async () => {
    const k = key, cur = store.current[k];
    if (!cur?.more || !cur.cursor || loading.current) return;
    loading.current = true;
    try {
      const snap = await (isGroupId(peer) ? groupDocs(db, uid, peer, cur.cursor) : getDocs(threadQuery(db, uid, peer, cur.cursor))), now = store.current[k];
      set(store, bump, k, { ...now, messages: mergeThread(now.messages, snap.docs.map(row)), paged: true, cursor: last(snap.docs) ?? now.cursor, more: snap.docs.length === THREAD_PAGE });
    } finally { loading.current = false; }
  };

  const loaded = (store.current[key] ?? blank).messages.length;
  useEffect(() => { if (key && loaded > count) setReach({ key, count: liveCount(loaded) }); }, [key, loaded, count]);

  /** The sender sees its own edit or delete at once; the listener keeps everyone in sync. */
  const patch = (id, data) => { const cur = store.current[key]; if (cur) { store.current[key] = { ...cur, messages: patchThread(cur.messages, id, data) }; bump((n) => n + 1); } };

  return { messages: (store.current[key] ?? blank).messages, loadOlder, patch };
}
