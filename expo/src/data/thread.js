import { useEffect, useRef, useState } from 'react';
import {
  collection, getDocs, limit, onSnapshot, orderBy, query, startAfter, where,
} from 'firebase/firestore';
import { MESSAGE } from './schema.js';
import { firestoreDb } from './firebase';

export const THREAD_PAGE = 10;

/** One chat: caller is a member, and both ends are this pair. Desc + limit, never offset. */
export function threadQuery(db, uid, peer, cursor) {
  const base = query(
    collection(db, MESSAGE),
    where('members', 'array-contains', uid),
    where('from', 'in', [uid, peer]),
    where('to', 'in', [uid, peer]),
    orderBy('createdAt', 'desc'),
    limit(THREAD_PAGE),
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

export function latestInboundQuery(db, uid, peer) {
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

const blank = { messages: [], cursor: null, more: false, paged: false };
const last = (docs) => docs[docs.length - 1] ?? null;

/** Per-chat cache: a switch renders the picked chat's rows on its first frame (no stale or empty flash) and keeps its pages. */
export function useThread(uid, peer) {
  const db = firestoreDb(), store = useRef({}), loading = useRef(false), [, bump] = useState(0);
  const key = db && uid && peer ? uid + '/' + peer : '';
  const put = (k, rows, next) => { store.current[k] = { ...next, messages: mergeThread(next.messages, rows) }; bump((n) => n + 1); };

  useEffect(() => {
    if (!key) return undefined;
    let first = true;
    return onSnapshot(threadQuery(db, uid, peer), (snap) => {
      const rows = snap.docs.map(row), cur = store.current[key] ?? blank;
      if (snap.metadata.fromCache && !cur.messages.length && rows.length < THREAD_PAGE) return; // a partial local hit (e.g. the unread-halo doc), not this chat's page
      // Back after a full page arrived while away: the cache would have a hole, so start over.
      const base = first && rows.length === THREAD_PAGE && !cur.messages.some((m) => m.id === rows[rows.length - 1].id) ? blank : cur;
      first = false;
      const gone = deletedIds(snap.docChanges(), rows);
      put(key, rows, { ...base, messages: base.messages.filter((m) => !gone.includes(m.id)), cursor: base.cursor ?? last(snap.docs), more: base.paged ? base.more : rows.length === THREAD_PAGE });
    }, console.warn);
  }, [db, uid, peer, key]);

  const loadOlder = async () => {
    const k = key, cur = store.current[k];
    if (!cur?.more || !cur.cursor || loading.current) return;
    loading.current = true;
    try {
      const snap = await getDocs(threadQuery(db, uid, peer, cur.cursor)), now = store.current[k];
      put(k, snap.docs.map(row), { ...now, paged: true, cursor: last(snap.docs) ?? now.cursor, more: snap.docs.length === THREAD_PAGE });
    } finally { loading.current = false; }
  };

  return { messages: (store.current[key] ?? blank).messages, loadOlder };
}
