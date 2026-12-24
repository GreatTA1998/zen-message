import { useCallback, useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { USER } from './schema.js';
import { STICKERS, patchSavedStickers } from '../stickers.js';
import { firestoreDb } from './firebase';

/** Live subscription to the signed-in user's saved drawing stickers (zenUsers/{uid}/stickers). */
export function useStickers(uid) {
  const [state, setState] = useState({ uid: null, items: [] });

  useEffect(() => {
    const d = firestoreDb();
    if (!uid || !d) {
      setState({ uid: uid || null, items: [] });
      return undefined;
    }
    let alive = true;
    const stop = onSnapshot(
      collection(d, USER, uid, STICKERS),
      (snap) => {
        if (!alive) return;
        const items = snap.docs
          .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
          .filter((item) => typeof item.ref === 'string' && item.ref)
          .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
        setState({ uid, items });
      },
      (err) => {
        console.warn('[stickers] listen', err?.code || err?.message);
      },
    );
    return () => { alive = false; stop(); };
  }, [uid]);

  const patch = useCallback((ref, saved) => {
    setState((cur) => (cur.uid === uid ? { ...cur, items: patchSavedStickers(cur.items, ref, saved) } : cur));
  }, [uid]);

  return {
    savedStickers: state.uid === uid ? state.items : [],
    patchSticker: patch,
  };
}
