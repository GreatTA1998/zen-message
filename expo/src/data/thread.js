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
  if (isGroupId(peer)) return groupThreadQuery(db, uid, peer, cursor, count);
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

/** A group chat is every message to the group, whoever spoke; members-only via the message's own snapshot. */
function groupThreadQuery(db, uid, group, cursor, count) {
  return cursor ? query(
    collection(db, MESSAGE),
    where('members', 'array-contains', uid),
    where('to', '==', group),
    orderBy('createdAt', 'desc'),
    startAfter(cursor),
    limit(THREAD_PAGE),
  ) : query(
    collection(db, MESSAGE),
    where('members', 'array-contains', uid),
    where('to', '==', group),
    orderBy('createdAt', 'desc'),
    limit(count),
  );
}

/** Newest message in a chat for the unread halo. For a group that is its newest message by anyone (mine reads as seen). */
export function latestInboundQuery(db, uid, peer) {
  if (isGroupId(peer)) {
    return query(
      collection(db, MESSAGE),
      where('members', 'array-contains', uid),
      where('to', '==', peer),
      orderBy('createdAt', 'desc'),
      limit(1),
    );
  }
  return query(
    collection(db, MESSAGE),
    where('members', 'array-contains', uid),
    where('from', '==', peer),
    where('to', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(1),
  );
}

const row = (d) => ({ id: d.id, ...d.data() });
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

/** Per-chat cache: a switch renders the picked chat's rows on its first frame (no stale or empty flash) and keeps its pages. */
export function useThread(uid, peer) {
  const db = firestoreDb(), store = useRef({}), loading = useRef(false), [, bump] = useState(0);
  // Older pages loaded by loadOlder sit outside the newest-10 listener, so the listener widens to cover every loaded message.
  const [reach, setReach] = useState({ key: '', count: THREAD_PAGE });
  const key = db && uid && peer ? uid + '/' + peer : '';
  const count = reach.key === key ? reach.count : THREAD_PAGE;
  const put = (k, rows, next) => {
    store.current[k] = { ...next, messages: mergeThread(next.messages, rows) };
    saveCache('thread.' + k, store.current[k].messages.slice(-THREAD_PAGE).map(({ sentAt, ...m }) => m));
    bump((n) => n + 1);
  };

  // Cold start: the chat's last saved page renders before the listener's first answer.
  useEffect(() => {
    if (key && !store.current[key]) loadCache('thread.' + key).then((rows) => { if (rows?.length && !store.current[key]) { store.current[key] = { ...blank, messages: rows }; bump((n) => n + 1); } });
  }, [key]);

  useEffect(() => {
    if (!key) return undefined;
    let first = true;
    return onSnapshot(threadQuery(db, uid, peer, undefined, count), (snap) => {
      const rows = snap.docs.map(row), cur = store.current[key] ?? blank, cached = snap.metadata.fromCache;
      if (cached && !cur.messages.length && rows.length < THREAD_PAGE) return; // a partial local hit (e.g. the unread-halo doc), not this chat's page
      const fresh = first && !cached, oldest = rows.length === count ? rows[rows.length - 1].createdAt : -Infinity;
      if (fresh) first = false;
      // First server answer is the truth for its window: drop saved rows it no longer has (deleted while away); a full page with none of them starts over.
      const base = !fresh ? cur : oldest > -Infinity && !cur.messages.some((m) => m.id === rows[rows.length - 1].id) ? blank
        : { ...cur, messages: cur.messages.filter((m) => m.createdAt < oldest || rows.some((r) => r.id === m.id)) };
      const gone = deletedIds(snap.docChanges(), rows, count);
      put(key, rows, { ...base, messages: base.messages.filter((m) => !gone.includes(m.id)), cursor: base.cursor ?? (cached ? null : last(snap.docs)), more: base.paged ? base.more : rows.length === count });
    }, console.warn);
  }, [db, uid, peer, key, count]);

  const loadOlder = async () => {
    const k = key, cur = store.current[k];
    if (!cur?.more || !cur.cursor || loading.current) return;
    loading.current = true;
    try {
      const snap = await getDocs(threadQuery(db, uid, peer, cur.cursor)), now = store.current[k];
      put(k, snap.docs.map(row), { ...now, paged: true, cursor: last(snap.docs) ?? now.cursor, more: snap.docs.length === THREAD_PAGE });
    } finally { loading.current = false; }
  };

  const loaded = (store.current[key] ?? blank).messages.length;
  useEffect(() => { if (key && loaded > count) setReach({ key, count: liveCount(loaded) }); }, [key, loaded, count]);

  /** The sender sees its own edit or delete at once; the listener keeps everyone in sync. */
  const patch = (id, data) => { const cur = store.current[key]; if (cur) { store.current[key] = { ...cur, messages: patchThread(cur.messages, id, data) }; bump((n) => n + 1); } };

  return { messages: (store.current[key] ?? blank).messages, loadOlder, patch };
}
