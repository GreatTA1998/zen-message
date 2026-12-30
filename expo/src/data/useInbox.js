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
import { rememberInboxGroups } from './inboxGroups.js';
import { rememberReplyLater } from './replyLater.js';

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
      ...(e.replyLater === true ? { replyLater: true } : {}),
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
      intervalDays: [1, 2, 3, 7].includes(settings.intervalDays) ? settings.intervalDays : 1,
      anchorDate: typeof settings.anchorDate === 'string' ? settings.anchorDate : null,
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
  // Ids whose profile query has answered at all (cache, server or error): nothing more to wait for from the cache.
  const [answeredPeers, setAnswered] = useState(() => new Set());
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
        setAnswered((prev) => new Set([...prev, ...part]));
        setReady(true);
      },
      () => { setAnswered((prev) => new Set([...prev, ...part])); setReady(true); },
    ));
    return () => unsubs.forEach((u) => u());
  }, [db, key]);
  return { peers, ready, confirmedPeers, answeredPeers };
}

/**
 * Names and avatars to show while a peer profile query has not answered yet.
 * Live profiles win; a profile the server confirmed missing stays missing (deleted-account cleanup);
 * any other gap is filled from the last known profiles (the saved inbox copy, earlier live answers).
 */
export function withKnownPeers(peers = {}, confirmedPeers, known = {}) {
  const out = { ...peers };
  for (const [id, p] of Object.entries(known || {})) {
    if (!p || out[id] || confirmedPeers?.has(id)) continue;
    out[id] = p;
  }
  return out;
}

/** Profiles remembered from a saved inbox copy: its people map, plus contact cards for older copies without one. */
export function savedPeers(saved) {
  const out = {};
  for (const c of [...(saved?.contacts || []), ...(saved?.blocked || [])]) {
    if (c?.id && (c.firstName || c.avatar)) out[c.id] = { firstName: c.firstName || '', avatar: c.avatar || null };
  }
  for (const [id, p] of Object.entries(saved?.people || {})) if (p) out[id] = p;
  return out;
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
  useEffect(() => rememberInboxGroups(uid, groups.error ? null : groups.value), [uid, groups.value, groups.error]);
  const edgeIds = useMemo(() => (edges.value || []).map((e) => e.id), [edges.value]);
  const profileIds = useMemo(() => [...new Set([...edgeIds, ...Object.values(groups.value || {}).flat()])].filter((id) => id !== uid), [edgeIds, groups.value, uid]);
  const { peers, ready: peersReady, confirmedPeers, answeredPeers } = usePeerProfiles(profileIds);
  const latest = useLatestInbound(uid, edgeIds);

  const [saved, setSaved] = useState(null), [savedLoaded, setSavedLoaded] = useState(false), confirmed = useRef('');
  useEffect(() => {
    setSaved(null); setSavedLoaded(!uid);
    if (!uid) return undefined;
    let stop = false;
    loadCache('inbox.' + uid).then((v) => { if (stop) return; setSaved(v?.user?.id === uid ? v : null); setSavedLoaded(true); });
    return () => { stop = true; };
  }, [uid]);

  // Keep the last known profile of every peer, so a peer whose query has not answered yet still shows its name and avatar.
  const known = useRef({ uid: null, peers: {} });
  if (known.current.uid !== uid) known.current = { uid, peers: {} };
  if (saved) known.current.peers = { ...savedPeers(saved), ...known.current.peers };
  for (const [id, p] of Object.entries(peers)) known.current.peers[id] = p;
  for (const id of confirmedPeers) if (!peers[id]) delete known.current.peers[id];
  const shownPeers = withKnownPeers(peers, confirmedPeers, known.current.peers);
  // Every peer profile query has answered from the server: only then can live profiles be judged missing or present.
  const peersSettled = profileIds.every((id) => confirmedPeers.has(id));
  // Every peer profile query has answered at least from the cache.
  const peersAnswered = profileIds.every((id) => answeredPeers.has(id) || confirmedPeers.has(id));

  const ready = Boolean(uid) && settings.ready && profile.ready && edges.ready && groups.ready && latest.ready && peersReady;
  const inbox = ready
    ? toInbox({
      uid,
      profile: profile.value,
      settings: settings.value || { mode: 'batched', dayHour: 19, dayMinute: 0, offsetMinutes: 0, onboarded: false },
      edges: edges.value || [],
      peers: shownPeers,
      confirmedPeers,
      groups: groups.value || {},
      messages: latest.rows,
      lastRead: reads.ready && !reads.error ? reads.value : undefined,
    })
    : null;

  // The live inbox takes over only once the server has answered the peer profiles too; otherwise contacts
  // would briefly render their raw ids (edges usually arrive before zenProfiles).
  if (inbox && !settings.cached && !edges.cached && peersSettled) confirmed.current = uid;
  const live = confirmed.current === uid && Boolean(uid);
  // Never save a copy whose peer profiles are still loading: it would cache empty names.
  useEffect(() => { if (live && inbox && peersSettled) saveCache('inbox.' + uid, inbox); });
  const savedHere = Boolean(uid) && saved?.user?.id === uid;
  // With no saved copy to show, keep waiting (still on the saved copy or boot) until the cache has answered
  // the saved-copy read and every peer profile query, instead of painting contacts with raw ids.
  const hold = !live && !savedHere && (!savedLoaded || !peersAnswered);
  const shown = pickInbox({ uid, live, inbox: hold ? null : inbox, saved });
  const replyLaterSource = edges.value && !edges.error ? edges.value : shown?.user?.id === uid && uid ? shown.contacts : null;
  useEffect(() => { rememberReplyLater(uid, replyLaterSource); }, [uid, replyLaterSource]);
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
