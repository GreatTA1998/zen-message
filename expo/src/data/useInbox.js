import { useEffect, useMemo, useState } from 'react';
import {
  collection, doc, documentId, onSnapshot, query, where,
} from 'firebase/firestore';
import { PROFILE, USER, isGroupId, isZenId, normalizeId } from './schema.js';
import { firestoreDb } from './firebase';
import { latestInboundQuery } from './thread.js';
import { useSnapshot } from './useSnapshot.js';

const intOr = (v, fb) => (Number.isInteger(v) ? v : fb);
const chunk = (ids, n = 30) => {
  const out = [];
  for (let i = 0; i < ids.length; i += n) out.push(ids.slice(i, i + n));
  return out;
};

export function toMessage(row, uid, peers = {}) {
  const mine = row.from === uid;
  const peer = mine ? row.to : row.from;
  return {
    id: row.id,
    contactId: peer,
    contactName: peers[peer]?.firstName || peer,
    body: row.body || '',
    photo: row.photo || null,
    sticker: row.sticker || null,
    intent: row.intent,
    createdAt: row.createdAt,
    releaseAt: row.receiveBy ?? null,
    direction: mine ? 'out' : 'in',
    visible: true,
  };
}

/** Pure inbox assembly for ChatScreen (no effects/digest — server pushes). */
export function toInbox({ uid, profile, settings, edges = [], peers = {}, messages = [] }) {
  if (!uid || !settings) return null;
  const user = {
    id: uid,
    friendCode: isZenId(profile?.friendCode) ? normalizeId(profile.friendCode) : uid,
    firstName: profile?.firstName || '',
    avatar: typeof profile?.avatar === 'string' && profile.avatar ? profile.avatar : null,
    onboarded: settings.onboarded === true,
  };
  // Peer schedule fields are private (zenUsers); cards only get public profile + own edge.
  const contacts = edges.map((e) => {
    const p = peers[e.id] || {};
    return {
      id: e.id,
      firstName: p.firstName || '',
      avatar: typeof p.avatar === 'string' && p.avatar ? p.avatar : null,
      status: e.status || 'active',
      notifyAll: e.notifyAll === true,
      dayHour: 19,
      dayMinute: 0,
      offsetMinutes: 0,
    };
  });
  return {
    user,
    contacts,
    state: {
      mode: settings.mode || 'batched',
      dayHour: intOr(settings.dayHour, 19),
      dayMinute: intOr(settings.dayMinute, 0),
      messages: messages.map((m) => toMessage(m, uid, peers)),
    },
  };
}

function usePeerProfiles(ids) {
  const db = firestoreDb();
  const key = ids.slice().sort().join(',');
  const [peers, setPeers] = useState({});
  const [ready, setReady] = useState(!ids.length);
  useEffect(() => {
    // Keep ready true across edge-id growth (R28). Flipping false blanks BootPhase and
    // unmounts ChatScreen so pending-in never appears until relaunch.
    if (!db || !ids.length) { setPeers({}); setReady(true); return undefined; }
    const want = new Set(ids);
    const unsubs = chunk(ids).map((part) => onSnapshot(
      query(collection(db, PROFILE), where(documentId(), 'in', part)),
      (snap) => {
        setPeers((prev) => {
          const next = {};
          for (const id of want) if (prev[id]) next[id] = prev[id];
          for (const d of snap.docs) next[d.id] = d.data();
          return next;
        });
        setReady(true);
      },
      () => setReady(true),
    ));
    return () => unsubs.forEach((u) => u());
  }, [db, key]);
  return { peers, ready };
}

export function useInbox(uid) {
  const db = firestoreDb();
  const userRef = useMemo(() => (uid && db ? doc(db, USER, uid) : null), [uid, db]);
  const profileRef = useMemo(() => (uid && db ? doc(db, PROFILE, uid) : null), [uid, db]);
  const contactsQ = useMemo(() => (uid && db ? collection(db, USER, uid, 'contacts') : null), [uid, db]);
  const settings = useSnapshot(userRef, (s) => (s.exists() ? s.data() : null));
  const profile = useSnapshot(profileRef, (s) => (s.exists() ? s.data() : null));
  // Group chats ship dormant: G edges stay hidden until the group UI lands.
  const edges = useSnapshot(contactsQ, (s) => s.docs.filter((d) => !isGroupId(d.id)).map((d) => ({ id: d.id, ...d.data() })));
  const edgeIds = useMemo(() => (edges.value || []).map((e) => e.id), [edges.value]);
  const { peers, ready: peersReady } = usePeerProfiles(edgeIds);
  const latest = useLatestInbound(uid, edgeIds);

  const ready = Boolean(uid) && settings.ready && profile.ready && edges.ready && latest.ready && peersReady;
  const inbox = ready
    ? toInbox({
      uid,
      profile: profile.value,
      settings: settings.value || { mode: 'batched', dayHour: 19, dayMinute: 0, offsetMinutes: 0, onboarded: false },
      edges: edges.value || [],
      peers,
      messages: latest.rows,
    })
    : null;

  return { inbox, ready: ready && inbox != null, error: settings.error || profile.error || edges.error || latest.error || null };
}

/** One latest inbound per contact, for unread halos. The open chat loads its own page. */
function useLatestInbound(uid, ids) {
  const db = firestoreDb();
  const key = ids.slice().sort().join(',');
  const [rows, setRows] = useState([]);
  const [ready, setReady] = useState(!ids.length);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!db || !uid || !ids.length) { setRows([]); setReady(true); setError(null); return undefined; }
    const seen = new Set();
    const latest = {};
    const unsubs = ids.map((peer) => onSnapshot(
      latestInboundQuery(db, uid, peer),
      (snap) => {
        latest[peer] = snap.docs[0] ? { id: snap.docs[0].id, ...snap.docs[0].data() } : null;
        setRows(ids.map((id) => latest[id]).filter(Boolean));
        seen.add(peer);
        if (seen.size === ids.length) setReady(true);
      },
      (err) => { setError(err); seen.add(peer); if (seen.size === ids.length) setReady(true); },
    ));
    return () => unsubs.forEach((u) => u());
  }, [db, uid, key]);
  return { rows, ready, error };
}
