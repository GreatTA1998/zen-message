import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, firestoreDb, setDoc } from './data/firebase';
// This runtime's firebase wrappers do not re-export onSnapshot; useSnapshot.js imports it from firebase/firestore directly.
import { onSnapshot } from 'firebase/firestore';
import { CONTACT_PREFS, PREF_FIELDS, prefPatch, reconcilePref, remotePref } from './contactPrefsSync';
import {
  loadArchivedContacts, loadContactOrder, loadContactPrefStamp, saveArchivedContacts, saveContactOrder, saveContactPrefStamp,
} from './session';

const FIELDS = ['order', 'archived'];
const EMPTY = { order: [], archived: {} };

/**
 * Contact strip order and archived contacts, synced across the account's devices.
 * Paints the cached copy first, then follows zenContactPrefs/{uid} live. Edits apply at once and are written through.
 */
export function useContactPrefs(accountId) {
  const [prefs, setPrefs] = useState(EMPTY);
  const s = useRef(null);

  const settle = useCallback((field) => {
    const st = s.current;
    if (!st || !st.alive || !st.loaded) return;
    const local = { value: st.local[field], at: st.at[field] };
    const next = reconcilePref(field, local, st.remote ? remotePref(field, st.remote.data) : null, st.pending[field] > 0);
    st.local[field] = next.value;
    st.at[field] = next.at;
    st.show();
    if (!st.remote) return;
    // Cache whatever we settled on, so the next launch paints it straight away.
    st.saveLocal(field, next.value, next.at);
    // Upload a given local copy once, so a failed write does not retry in a loop.
    const key = JSON.stringify([next.value, next.at]);
    if (next.write && st.sent[field] !== key) { st.sent[field] = key; st.upload(field, next.value, next.at || Date.now()); }
  }, []);

  useEffect(() => {
    if (!accountId) { s.current = null; setPrefs(EMPTY); return undefined; }
    const st = {
      alive: true, loaded: false, remote: null,
      local: { ...EMPTY }, at: { order: 0, archived: 0 }, pending: { order: 0, archived: 0 }, sent: { order: null, archived: null }, edited: { order: false, archived: false },
    };
    s.current = st;
    st.show = () => { if (st.alive) setPrefs({ order: st.local.order, archived: st.local.archived }); };
    st.saveLocal = (field, value, at) => {
      (field === 'order' ? saveContactOrder(accountId, value) : saveArchivedContacts(accountId, value)).catch(() => {});
      saveContactPrefStamp(accountId, field, at).catch(() => {});
    };
    st.upload = (field, value, at) => {
      const db = firestoreDb();
      if (!db) return;
      st.pending[field] += 1;
      if (!st.at[field]) { st.at[field] = at; saveContactPrefStamp(accountId, field, at).catch(() => {}); }
      setDoc(doc(db, CONTACT_PREFS, accountId), prefPatch(field, value, st.at[field]), { merge: true })
        .catch((e) => console.warn('[contact-prefs] save', field, e?.code || e))
        .finally(() => { st.pending[field] -= 1; if (st.pending[field] === 0) settle(field); });
    };
    st.edit = (field, value) => {
      st.edited[field] = true;
      st.local[field] = PREF_FIELDS[field].normalize(value);
      st.at[field] = Math.max(Date.now(), (st.at[field] || 0) + 1);
      st.show();
      st.saveLocal(field, st.local[field], st.at[field]);
      st.upload(field, st.local[field], st.at[field]);
    };
    Promise.all([loadContactOrder(accountId), loadArchivedContacts(accountId), loadContactPrefStamp(accountId, 'order'), loadContactPrefStamp(accountId, 'archived')])
      .then(([order, archived, orderAt, archivedAt]) => {
        if (!st.alive) return;
        // An edit made before the cache loaded wins over the cache.
        if (!st.edited.order) { st.local.order = order; st.at.order = orderAt; }
        if (!st.edited.archived) { st.local.archived = archived; st.at.archived = archivedAt; }
        st.loaded = true;
        st.show();
        FIELDS.forEach(settle);
      });
    const db = firestoreDb();
    const unsub = db ? onSnapshot(doc(db, CONTACT_PREFS, accountId),
      (snap) => {
        if (!st.alive) return;
        // Offline with nothing cached: not an answer yet, keep the local copy.
        if (snap.metadata?.fromCache && !snap.exists()) return;
        st.remote = { data: snap.exists() ? snap.data() : undefined };
        FIELDS.forEach(settle);
      },
      (e) => console.warn('[contact-prefs] listen', e?.code || e)) : null;
    return () => { st.alive = false; if (typeof unsub === 'function') unsub(); };
  }, [accountId, settle]);

  const setOrder = useCallback((ids) => { s.current?.edit?.('order', ids); }, []);
  const setArchived = useCallback((next) => {
    const st = s.current;
    if (!st) return;
    const prev = st.local.archived;
    const value = typeof next === 'function' ? next(prev) : next;
    if (value !== prev) st.edit?.('archived', value);
  }, []);
  return { contactOrder: prefs.order, archivedContacts: prefs.archived, setOrder, setArchived };
}
