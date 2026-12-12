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

export function useThread(uid, peer) {
  const db = firestoreDb();
  const [messages, setMessages] = useState([]);
  const [ready, setReady] = useState(!peer);
  const [error, setError] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const cursor = useRef(null);
  const loading = useRef(false);
  const paged = useRef(false);
  const gen = useRef(0);

  useEffect(() => {
    const mine = ++gen.current;
    cursor.current = null;
    loading.current = false;
    paged.current = false;
    setMessages([]);
    setHasMore(false);
    setError(null);
    if (!db || !uid || !peer) { setReady(true); return undefined; }
    setReady(false);
    return onSnapshot(
      threadQuery(db, uid, peer),
      (snap) => {
        if (gen.current !== mine) return;
        setMessages((prev) => mergeThread(prev, snap.docs.map(row)));
        if (!cursor.current && snap.docs.length) cursor.current = snap.docs[snap.docs.length - 1];
        if (!paged.current) setHasMore(snap.docs.length === THREAD_PAGE);
        setReady(true);
        setError(null);
      },
      (err) => { if (gen.current === mine) { setError(err); setReady(true); } },
    );
  }, [db, uid, peer]);

  const loadOlder = async () => {
    if (!db || !uid || !peer || !hasMore || loading.current || !cursor.current) return;
    const mine = gen.current;
    loading.current = true;
    paged.current = true;
    try {
      const snap = await getDocs(threadQuery(db, uid, peer, cursor.current));
      if (gen.current !== mine) return;
      setMessages((prev) => mergeThread(prev, snap.docs.map(row)));
      if (snap.docs.length) cursor.current = snap.docs[snap.docs.length - 1];
      setHasMore(snap.docs.length === THREAD_PAGE);
    } finally {
      if (gen.current === mine) loading.current = false;
    }
  };

  return { messages, ready, error, hasMore, loadOlder };
}
