import { useEffect, useMemo, useState } from 'react';
import { getDocs } from 'firebase/firestore';
import { firestoreDb } from './firebase';
import { threadQuery } from './thread';
import { loadCache, saveCache } from '../session.js';
import { collectOwnDrawings, isStickerRef, mergeStickerLists } from '../stickers.js';

/** Newest messages scanned per chat for the user's own drawings (same rules-allowed thread query the chat itself uses). */
const SCAN = 300;

/** Drawings the signed-in user sent across every chat, newest first. Read per chat with the existing thread queries, cached per account for cold start, and merged with own drawings seen live (open chat, outbox). */
export function useOwnDrawings(uid, chatIds, liveMessages = [], pendingKey = '') {
  const [state, setState] = useState({ uid: null, items: [] });
  const key = (chatIds || []).join(',');

  useEffect(() => {
    if (!uid) { setState({ uid: null, items: [] }); return undefined; }
    let alive = true;
    loadCache('ownDrawings.' + uid).then((rows) => {
      if (alive && Array.isArray(rows)) setState((cur) => (cur.uid === uid && cur.items.length ? cur : { uid, items: rows }));
    });
    return () => { alive = false; };
  }, [uid]);

  useEffect(() => {
    const db = firestoreDb();
    const ids = key ? key.split(',') : [];
    if (!uid || !db || !ids.length) return undefined;
    let alive = true;
    Promise.all(ids.map((peer) => getDocs(threadQuery(db, uid, peer, null, SCAN)).then(
      (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })),
      (err) => { console.warn('[stickers] own drawings', err?.code || err?.message); return null; },
    ))).then((pages) => {
      if (!alive) return;
      const ok = pages.filter(Boolean);
      if (!ok.length) return;
      // A chat that failed to load keeps its cached drawings instead of dropping them.
      setState((cur) => ({ uid, items: mergeStickerLists([collectOwnDrawings(ok.flat(), uid), pages.some((p) => !p) && cur.uid === uid ? cur.items : []], 60) }));
    });
    return () => { alive = false; };
  }, [uid, key, pendingKey]);

  const live = useMemo(() => collectOwnDrawings(liveMessages, uid), [liveMessages, uid]);
  const items = useMemo(
    () => mergeStickerLists([live, state.uid === uid ? state.items : []], 60).filter((i) => isStickerRef(i.ref)),
    [live, state, uid],
  );

  useEffect(() => { if (uid && state.uid === uid && state.items.length) saveCache('ownDrawings.' + uid, state.items); }, [uid, state]);

  return items;
}
