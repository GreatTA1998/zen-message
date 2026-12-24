import { ownDrawingsStorage as storage, subscribeOwnDrawings, updateRecord } from './ownDrawingsStore.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getDocs } from 'firebase/firestore';
import { firestoreDb } from './firebase';
import { threadQuery } from './thread';
import { collectOwnDrawings, isStickerRef } from '../stickers.js';
import { addOwn, backfillOwnDrawings, parseRecord, pendingOwnDrawings, recordKey, splitShelf } from './ownDrawings.js';

/** Newest messages scanned per chat, once per account, by the lazy backfill. */
const SCAN = 300;
/**
 * Saved stickers and own drawings (both from the live zenUsers/{uid}/stickers listener, split by the local record),
 * plus in-flight outbox drawings and own drawings visible in the open chat. The historical scan runs at most once
 * per account, lazily, when the lazy flag turns true (hold menu or sticker tray opened).
 */
export function useOwnDrawings(uid, chatIds, shelf = [], { pending = [], visible = [], lazy = false, saveShelf } = {}) {
  const [state, setState] = useState({ uid: null, rec: null });
  const key = (chatIds || []).join(',');
  const saveRef = useRef(saveShelf); saveRef.current = saveShelf;

  useEffect(() => {
    if (!uid) { setState({ uid: null, rec: null }); return undefined; }
    let alive = true;
    const onChange = (u, rec) => { if (alive && u === uid) setState({ uid, rec }); };
    const off = subscribeOwnDrawings(onChange);
    storage.getItem(recordKey(uid)).then((raw) => { if (alive) setState((cur) => (cur.uid === uid && cur.rec ? cur : { uid, rec: parseRecord(raw) })); }, () => {});
    return () => { alive = false; off(); };
  }, [uid]);

  // Own drawings visible in the open chat (already loaded, no extra reads) are remembered locally, so they stay
  // under "Your drawings" even when they were saved to the shelf before this version.
  const visibleOwn = useMemo(() => collectOwnDrawings(visible, uid).filter((i) => isStickerRef(i.ref)), [visible, uid]);
  const visibleKey = visibleOwn.map((i) => i.ref).join(',');
  useEffect(() => {
    if (uid && visibleKey) updateRecord(uid, (rec) => addOwn(rec, visibleKey.split(',')));
  }, [uid, visibleKey]);

  const backfilling = useRef(false);
  useEffect(() => {
    const db = firestoreDb();
    const ids = key ? key.split(',') : [];
    if (!lazy || !uid || !db || !ids.length || backfilling.current || !saveRef.current) return;
    backfilling.current = true;
    backfillOwnDrawings({
      uid,
      chatIds: ids,
      storage,
      scanChat: (peer) => getDocs(threadQuery(db, uid, peer, null, SCAN)).then((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      saveShelf: (ref, createdAt) => saveRef.current(ref, createdAt),
    }).then(
      (res) => {
        backfilling.current = res.complete === true;
        if (res.ran) storage.getItem(recordKey(uid)).then((raw) => setState({ uid, rec: parseRecord(raw) }), () => {});
      },
      () => { backfilling.current = false; },
    );
  }, [lazy, uid, key]);

  const rec = state.uid === uid && state.rec ? state.rec : null;
  const pendingOwn = useMemo(() => pendingOwnDrawings(pending, uid), [pending, uid]);
  return useMemo(() => {
    const live = dedupe([...pendingOwn, ...visibleOwn]);
    if (!rec) return { saved: shelf, own: live };
    return splitShelf(shelf, rec, live);
  }, [shelf, rec, pendingOwn, visibleOwn]);
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((i) => i?.ref && !seen.has(i.ref) && (seen.add(i.ref), true));
}
