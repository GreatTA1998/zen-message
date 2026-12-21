import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection, doc, documentId, onSnapshot, query, where,
} from 'firebase/firestore';
import { GROUP, PROFILE, USER, isGroupId, isZenId, normalizeId } from './schema.js';
import { firestoreDb } from './firebase';
import { latestInboundQuery } from './thread.js';
import { READ } from '../unread.js';
import { useSnapshot } from './useSnapshot.js';
import { loadCache, saveCache } from '../session.js';

const intOr = (v, fb) => (Number.isInteger(v) ? v : fb);
const chunk = (ids, n = 30) => {
  const out = [];
  for (let i = 0; i < ids.length; i += n) out.push(ids.slice(i, i + n));
  return out;
};

export function toMessage(row, uid, peers = {}) {
  const mine = row.from === uid, group = isGroupId(row.to);
  const peer = group || mine ? row.to : row.from;
  return {
    id: row.id,
    contactId: peer,
    ...(group && !mine ? { speaker: row.from } : {}),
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
export function toInbox({ uid, profile, settings, edges = [], peers = {}, confirmedPeers, groups = {}, messages = [], lastRead }) {
  if (!uid || !settings) return null;
  const user = {
    id: uid,
    friendCode: isZenId(profile?.friendCode) ? normalizeId(profile.friendCode) : uid,
    firstName: profile?.firstName || '',
    avatar: profile?.avatar || null,
    onboarded: settings.onboarded === true,
  };
  // Peer schedule fields are private (zenUsers); cards only get public profile + own edge.
  const blocked = edges.filter((e) => e.status === 'blocked').map((e) => ({ id: e.id, firstName: peers[e.id]?.firstName || '' }));
  const contacts = edges.filter((e) => e.status !== 'blocked').map((e) => {
    const p = peers[e.id] || {};
    // Accounts deleted before peers were marked (or when marking failed) leave an 'active' edge behind.
    // Once the server has answered the profile query for this id and no profile came back, treat it as deleted.
    const gone = Boolean(confirmedPeers?.has(e.id)) && !peers[e.id] && !isGroupId(e.id) && (!e.status || e.status === 'active');
    const status = gone ? 'deleted' : e.status || 'active';
    return {
      id: e.id,
      // A deleted account's profile is gone; its edge keeps the name it had.
      firstName: p.firstName || (status === 'deleted' ? e.firstName || '' : ''),
      avatar: p.avatar || null,
      status,
      notifyAll: e.notifyAll === true,
      ...(groups[e.id] ? { members: groups[e.id] } : {}),
      dayHour: 19,
      dayMinute: 0,
      offsetMinutes: 0,
    };
  });
  return {
    user,
    contacts,
    blocked, // people you blocked: off the strip, listed in the profile menu to unblock
    people: peers, // every profile the strip and group speakers need, by id
    lastRead, // { chatId: ms } from zenReads; null when not written yet, undefined until loaded
    state: {
      mode: settings.mode || 'batched',
      dayHour: intOr(settings.dayHour, 19),
      dayMinute: intOr(settings.dayMinute, 0),
      messages: messages.filter((m) => !blocked.some((b) => b.id === (m.from === uid ? m.to : m.from))).map((m) => toMessage(m, uid, peers)),
    },
  };
}

function usePeerProfiles(ids) {
  const db = firestoreDb();
  const key = ids.slice().sort().join(',');
  const [peers, setPeers] = useState({});
  const [ready, setReady] = useState(!ids.length);
  // Ids whose profile query the server has answered: only these may be judged missing (a cache answer can lack uncached profiles).
  const [confirmedPeers, setConfirmed] = useState(() => new Set());
  useEffect(() => {
    // Keep ready true across edge-id growth (R28). Flipping false blanks BootPhase and
    // unmounts ChatScreen so pending-in never appears until relaunch.
    if (!db || !ids.length) { setPeers({}); setReady(true); return undefined; }
    const want = new Set(ids);
    const unsubs = chunk(ids).map((part) => onSnapshot(
      query(collection(db, PROFILE), where(documentId(), 'in', part)),
      // Metadata changes too, so the server answer arrives even when it matches the cached one.
      { includeMetadataChanges: true },
      (snap) => {
        const fromServer = snap.metadata?.fromCache === false;
        setPeers((prev) => {
          const next = {};
          for (const id of want) if (prev[id]) next[id] = prev[id];
          // A server answer lists every profile that exists in this chunk; drop the ones it no longer has.
          if (fromServer) for (const id of part) delete next[id];
          for (const d of snap.docs) next[d.id] = d.data();
          return next;
        });
        if (fromServer) setConfirmed((prev) => new Set([...prev, ...part]));
        setReady(true);
      },
      () => setReady(true),
    ));
    return () => unsubs.forEach((u) => u());
  }, [db, key]);
  return { peers, ready, confirmedPeers };
}

export function useInbox(uid) {
  const db = firestoreDb();
  const userRef = useMemo(() => (uid && db ? doc(db, USER, uid) : null), [uid, db]);
  const profileRef = useMemo(() => (uid && db ? doc(db, PROFILE, uid) : null), [uid, db]);
  const contactsQ = useMemo(() => (uid && db ? collection(db, USER, uid, 'contacts') : null), [uid, db]);
  const settings = useSnapshot(userRef, (s) => (s.exists() ? s.data() : null));
  const profile = useSnapshot(profileRef, (s) => (s.exists() ? s.data() : null));
  const groupsQ = useMemo(() => (uid && db ? query(collection(db, GROUP), where('members', 'array-contains', uid)) : null), [uid, db]);
  const edges = useSnapshot(contactsQ, (s) => s.docs.map((d) => ({ id: d.id, ...d.data() })));
  // A failed groups listener only hides member names; it never blocks the inbox.
  const readRef = useMemo(() => (uid && db ? doc(db, READ, uid) : null), [uid, db]);
  const reads = useSnapshot(readRef, (s) => (s.exists() ? s.data().at || {} : null));
  const groups = useSnapshot(groupsQ, (s) => Object.fromEntries(s.docs.map((d) => [d.id, d.data().members || []])));
  const edgeIds = useMemo(() => (edges.value || []).map((e) => e.id), [edges.value]);
  const profileIds = useMemo(() => [...new Set([...edgeIds, ...Object.values(groups.value || {}).flat()])].filter((id) => id !== uid), [edgeIds, groups.value, uid]);
  const { peers, ready: peersReady, confirmedPeers } = usePeerProfiles(profileIds);
  const latest = useLatestInbound(uid, edgeIds);

  const ready = Boolean(uid) && settings.ready && profile.ready && edges.ready && groups.ready && latest.ready && peersReady;
  const inbox = ready
    ? toInbox({
      uid,
      profile: profile.value,
      settings: settings.value || { mode: 'batched', dayHour: 19, dayMinute: 0, offsetMinutes: 0, onboarded: false },
      edges: edges.value || [],
      peers,
      confirmedPeers,
      groups: groups.value || {},
      messages: latest.rows,
      lastRead: reads.ready && !reads.error ? reads.value : undefined,
    })
    : null;

  const [saved, setSaved] = useState(null), confirmed = useRef('');
  useEffect(() => { setSaved(null); if (uid) loadCache('inbox.' + uid).then((v) => setSaved(v?.user?.id === uid ? v : null)); }, [uid]);
  if (inbox && !settings.cached && !edges.cached) confirmed.current = uid;
  const live = confirmed.current === uid && Boolean(uid);
  useEffect(() => { if (live && inbox) saveCache('inbox.' + uid, inbox); });
  const shown = pickInbox({ uid, live, inbox, saved });
  return { inbox: shown, ready: shown != null, error: settings.error || profile.error || edges.error || latest.error || null };
}

/** Cold start renders the last server copy of this account's inbox at once. The live inbox takes over once the server has answered, and stays (a later offline answer is still newer than the copy); before that, a cache-only live inbox (offline, maybe empty) never hides the copy. */
export function pickInbox({ uid, live, inbox, saved }) {
  if (live) return inbox;
  return saved?.user?.id === uid && uid ? saved : inbox;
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
        latest[peer] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setRows(ids.flatMap((id) => latest[id] || []));
        seen.add(peer);
        if (seen.size === ids.length) setReady(true);
      },
      // A group you just left stops being readable before its edge leaves the strip; that is not a broken inbox.
      (err) => { if (!isGroupId(peer)) setError(err); seen.add(peer); if (seen.size === ids.length) setReady(true); },
    ));
    return () => unsubs.forEach((u) => u());
  }, [db, uid, key]);
  return { rows, ready, error };
}
