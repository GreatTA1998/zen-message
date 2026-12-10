import { createState, deliverMessage, messagePhoto } from './delivery.js';
import { accountCode, firstName, isLookupCode, normalizeCode } from './people.js';
import { OVERRIDE_ALL, readOverride } from './notifications/policy.js';
import { parseOffset } from './notifications/time.js';
import { rezone, seenContact, setMode, setSchedule, shown } from './notifications/schedule.js';
import { settle } from './notifications/reconcile.js';
import { ackEffects, outboxMessages, queueEffects, staleOutbox } from './notifications/outbox.js';
import { isMediaRef, mediaIdFor } from './mediaRef.js';
import { FIRESTORE_STRING_LIMIT, STORAGE_PUT_TIMEOUT_MS, utf8Bytes, withTimeout } from './timeout.js';
const STORE_KEY = 'zen-message.device';
const fail = (code) => { const e = new Error(code); e.code = code; throw e; };
async function defaultBytes(length) {
  const read = globalThis.crypto?.getRandomValues;
  if (typeof read === 'function') try { const out = new Uint8Array(length); read.call(globalThis.crypto, out); return out; } catch { /* Hermes */ }
  try { const Crypto = await import('expo-crypto'); if (typeof Crypto.getRandomBytes === 'function') return Crypto.getRandomBytes(length); } catch { /* Node */ }
  const out = new Uint8Array(length); for (let i = 0; i < length; i += 1) out[i] = Math.floor(Math.random() * 256); return out;
}
const kind = (c) => c?.status || 'active';
const avatarOf = (u) => (typeof u?.avatar === 'string' && u.avatar ? u.avatar : null);
const intOr = (v, fb) => (Number.isInteger(v) ? v : fb);
const isActive = (contacts, id) => { const want = normalizeCode(id); return contacts.some((i) => normalizeCode(i.id) === want && kind(i) === 'active'); };
const publicUser = (u) => ({ id: u.id, provider: u.provider, firstName: u.firstName || '', avatar: avatarOf(u), onboarded: u.onboarded ?? Boolean(u.firstName) });
const expoPushToken = (v) => { if (typeof v !== 'string') return null; const t = v.trim(); return /^ExponentPushToken\[[A-Za-z0-9_-]{8,160}\]$/.test(t) ? t : null; };
const contactCard = (users, c) => { const p = users[c.id]; return { id: c.id, firstName: p?.firstName || '', avatar: avatarOf(p), status: kind(c), notifyAll: readOverride(c) === OVERRIDE_ALL, dayHour: intOr(p?.dayHour, 19), dayMinute: intOr(p?.dayMinute, 0), offsetMinutes: intOr(p?.offsetMinutes, 0) }; };
function inbox(state, user) {
  return { user: publicUser(user), contacts: user.contacts.map((c) => contactCard(state.users, c)), effects: user.pendingEffects, state: { mode: user.mode, dayHour: intOr(user.dayHour, 19), dayMinute: intOr(user.dayMinute, 0), contactId: user.contactId, messages: user.messages, digest: user.digest } };
}
const keepAccount = (u) => ({ id: u.id, firstName: u.firstName || '', avatar: avatarOf(u), onboarded: u.onboarded ?? Boolean(u.firstName), contacts: u.contacts, pushToken: u.pushToken, offsetMinutes: u.offsetMinutes, provider: u.provider, subject: u.subject, identities: userIdentities(u), email: u.email || '', pendingEffects: u.pendingEffects, pushOutbox: u.pushOutbox });
function upsertContact(contacts, id, status) {
  const list = contacts || [], ix = list.findIndex((i) => i.id === id);
  if (ix < 0) return [...list, { id, status }];
  const cur = kind(list[ix]); if (cur === 'active' || cur === status) return list;
  const next = [...list]; next[ix] = { ...list[ix], id, status }; return next;
}
const rmContact = (contacts, id) => (contacts || []).filter((i) => i.id !== id);
const hasOverride = (contacts, id) => readOverride((contacts || []).find((x) => x.id === id)) === OVERRIDE_ALL;
const withOverride = (contacts, id, on) => (on ? contacts.map((x) => (x.id === id ? { ...x, notifyAll: true } : x)) : contacts);
const isBlocked = (u, other) => (u.blocked || []).includes(other);
const block = (u, other) => { if (!isBlocked(u, other)) u.blocked = [...(u.blocked || []), other]; };
function purgeThread(u, other) {
  u.contacts = rmContact(u.contacts, other);
  u.messages = (u.messages || []).filter((m) => m.contactId !== other);
  if (u.contactId === other) u.contactId = u.contacts[0]?.id ?? null;
}
function purgeUser(state, userId) {
  delete state.users[userId];
  for (const token of Object.keys(state.sessions)) if (state.sessions[token] === userId) delete state.sessions[token];
  for (const p of Object.values(state.users)) { purgeThread(p, userId); p.blocked = (p.blocked || []).filter((id) => id !== userId); }
  state.reports = (state.reports || []).filter((r) => r.reporterId !== userId && r.reportedId !== userId);
}
function blockPair(state, user, otherId) {
  const other = state.users[otherId]; if (!other || otherId === user.id) return false;
  purgeThread(user, otherId); purgeThread(other, user.id); block(user, otherId); block(other, user.id); return true;
}
function becomeFriends(state, a, b) { const L = state.users[a], R = state.users[b]; if (!L || !R) return; L.contacts = upsertContact(L.contacts, b, 'active'); R.contacts = upsertContact(R.contacts, a, 'active'); }
function sendFriendRequest(state, from, to) {
  if (isBlocked(from, to.id) || isBlocked(to, from.id)) fail('person_not_found');
  if (isActive(from.contacts, to.id) || isActive(to.contacts, from.id)) fail('already_friends');
  const inP = from.contacts.some((i) => i.id === to.id && kind(i) === 'pending-in'), outP = to.contacts.some((i) => i.id === from.id && kind(i) === 'pending-out');
  if (inP && outP) { becomeFriends(state, from.id, to.id); return; }
  if (from.contacts.some((i) => i.id === to.id)) return;
  from.contacts = upsertContact(from.contacts, to.id, 'pending-out'); to.contacts = upsertContact(to.contacts, from.id, 'pending-in');
}
const adopt = (u, next) => { const a = keepAccount(u); Object.assign(u, next, a); };
const userFrom = (state, token) => (state.sessions[token] ? state.users[state.sessions[token]] : null);
function userIdentities(user) {
  const listed = Array.isArray(user?.identities) ? user.identities : [];
  const primary = user?.provider && user?.subject ? [{ provider: user.provider, subject: user.subject }] : [];
  const seen = new Set();
  return [...primary, ...listed].filter((i) => { if (!i?.provider || !i?.subject) return false; const k = `${i.provider}:${i.subject}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
function attachIdentity(user, provider, subject) {
  const ids = userIdentities(user);
  if (ids.some((i) => i.provider === provider && i.subject === subject)) { user.identities = ids; return; }
  const next = [...ids, { provider, subject }], primary = next.find((i) => i.provider === 'apple') || next[0] || null;
  user.identities = next; if (primary) { user.provider = primary.provider; user.subject = primary.subject; }
}
const findByIdentity = (state, provider, subject) => Object.values(state.users).find((u) => userIdentities(u).some((i) => i.provider === provider && i.subject === subject)) ?? null;
const findByEmail = (state, email) => (email ? Object.values(state.users).find((u) => u.email === email) ?? null : null);
const mapGuestId = (id, guest, host) => (id === guest ? host : id);
function requirePersonId(raw) { const id = normalizeCode(raw); if (!isLookupCode(id)) fail('person_not_found'); return id; }
function requirePendingIn(state, user, id) { const other = state.users[id]; const pending = user.contacts.find((i) => i.id === id && kind(i) === 'pending-in'); if (!other || !pending) fail('person_not_found'); return other; }
function mergeUsers(state, host, guest) {
  if (!host || !guest || host.id === guest.id) return host;
  for (const i of userIdentities(guest)) attachIdentity(host, i.provider, i.subject);
  if (guest.email && !host.email) host.email = guest.email;
  if (guest.pushToken && !host.pushToken) host.pushToken = guest.pushToken;
  if (!host.firstName && guest.firstName) host.firstName = guest.firstName;
  host.onboarded = Boolean(host.onboarded || guest.onboarded || host.firstName);
  for (const c of guest.contacts || []) {
    if (c.id === host.id || c.id === guest.id) continue;
    host.contacts = withOverride(upsertContact(host.contacts, c.id, c.status || 'active'), c.id, readOverride(c) === OVERRIDE_ALL);
    const peer = state.users[c.id]; if (!peer) continue;
    // The peer's override on the guest carries over to the merged person.
    const peerOverride = hasOverride(peer.contacts, guest.id);
    peer.contacts = withOverride(upsertContact(rmContact(peer.contacts, guest.id), host.id, c.status || 'active'), host.id, peerOverride);
    peer.messages = (peer.messages || []).map((m) => (m.contactId === guest.id ? { ...m, contactId: host.id } : m));
    if (peer.contactId === guest.id) peer.contactId = host.id;
  }
  for (const m of guest.messages || []) if (m.contactId !== host.id && m.contactId !== guest.id) host.messages = [...(host.messages || []), m];
  host.contacts = rmContact(host.contacts, guest.id);
  if (host.contactId === guest.id) host.contactId = host.contacts[0]?.id ?? null;
  for (const token of Object.keys(state.sessions)) if (state.sessions[token] === guest.id) state.sessions[token] = host.id;
  state.reports = (state.reports || []).map((r) => ({ ...r, reporterId: mapGuestId(r.reporterId, guest.id, host.id), reportedId: mapGuestId(r.reportedId, guest.id, host.id) }));
  delete state.users[guest.id]; return host;
}
function absorbSelfDuplicate(state, user) {
  if (!userIdentities(user).some((i) => i.provider === 'google')) return user;
  const contacts = user.contacts || [];
  if (contacts.length !== 1 || kind(contacts[0]) !== 'active') return user;
  const other = state.users[contacts[0].id];
  if (!other || other.provider !== 'apple' || !user.firstName || user.firstName !== other.firstName) return user;
  if (!(other.contacts || []).some((i) => i.id === user.id && kind(i) === 'active')) return user;
  return mergeUsers(state, other, user);
}
export function createDeviceApi(storage, randomBytes = defaultBytes, { mediaTimeoutMs = STORAGE_PUT_TIMEOUT_MS } = {}) {
  async function bytes(n) { const s = await randomBytes(n); return s instanceof Uint8Array ? s : Uint8Array.from(s); }
  async function hex(n) { const s = await bytes(n); return [...s].map((v) => v.toString(16).padStart(2, '0')).join(''); }
  function mintCode(users, provider, subject) {
    const code = accountCode(provider, subject, (c) => { const o = users[c]; return Boolean(o && (o.provider !== provider || o.subject !== subject)); });
    if (!code) fail('code_exhausted'); return code;
  }
  function linkIncomingContacts(state, user) {
    let changed = false;
    for (const m of user.messages || []) {
      if (m.direction !== 'in' || !m.contactId || m.contactId === user.id) continue;
      const pid = normalizeCode(m.contactId); if (!isLookupCode(pid) || !state.users[pid]) continue;
      if (!isActive(user.contacts, pid)) { user.contacts = upsertContact(user.contacts, pid, 'active'); changed = true; }
      if (!user.contactId) { user.contactId = pid; changed = true; }
    }
    return changed;
  }
  const loaded = new WeakMap();
  const load = async (store) => {
    const raw = await store.getItem(STORE_KEY), p = raw ? JSON.parse(raw) : {}, state = { ...p, users: p.users || {}, sessions: p.sessions || {} };
    loaded.set(state, JSON.stringify(state)); return state;
  };
  /** Stores only a changed state: a request that changes nothing never rewrites the shared doc, so it never fails a
   *  concurrent write's precondition. `force` rewrites anyway (the cron rebuilding a stale gate). */
  const save = async (store, state, force) => {
    const json = JSON.stringify(state);
    if (!force && json === loaded.get(state)) return;
    if (utf8Bytes(json) > FIRESTORE_STRING_LIMIT) fail('message_invalid');
    return store.setItem(STORE_KEY, json, state);
  };
  /** Route a pure result's effects (pendingEffects + push outbox) onto the stored user, in the same commit. */
  const queue = (user, effects, now = Date.now()) => { const { user: next, added } = queueEffects(user, effects, now); Object.assign(user, next); return outboxMessages(user, added); };
  /** Adopt a pure result onto the stored user; returns the outbox messages to send after the commit. */
  const apply = (user, { state, effects }, now) => { adopt(user, state); return effects.length ? queue(user, effects, now) : []; };
  /** Settles `users` (reconcile + due digests) — the people a request touched; the cron settles everyone — then saves. */
  async function commit(store, state, users, { force = false } = {}) {
    const queued = [], now = Date.now();
    for (const user of users) {
      const settled = settle(user, now);
      if (settled.state === user) continue;
      const outbox = apply(user, settled, now);
      if (settled.effects.length) queued.push({ recipient: user, effects: settled.effects, outbox });
    }
    await save(store, state, force);
    if (typeof store.onDeliver === 'function') for (const item of queued) store.onDeliver(item.recipient, item.effects, item.outbox);
    return queued;
  }
  const commitInbox = async (store, state, user, others = []) => { await commit(store, state, [user, ...others]); return inbox(state, user); };
  const adoptCommitInbox = async (store, state, user, result) => { apply(user, result); return commitInbox(store, state, user); };
  const commitOk = async (store, state, users) => { await commit(store, state, users); return { ok: true }; };
  const transaction = (work) => (typeof storage.transact === 'function' ? storage.transact(work) : work(storage));
  const run = (path, { token, method = 'GET', body } = {}) => transaction((store) => handle(store, path, { token, method, body }));
  /**
   * Move a message's drawing/photo to Firebase Storage before the state-doc transaction, so the shared doc only
   * grows by a short ref. A hung or failed put (412, timeout, no auth) falls back to inline only if the state doc
   * still fits under Firestore's 1 MiB field cap; otherwise save() rejects as message_invalid (permanent).
   */
  async function offloadMedia(body) {
    if (typeof storage.putMedia !== 'function' || !body || typeof body !== 'object') return body;
    let next = body, fallback = null;
    const putTimedOut = () => { const e = new Error('storage_timeout'); e.code = 'storage_408'; e.status = 408; return e; };
    for (const kind of ['sticker', 'photo']) {
      if (kind === 'photo' && body.sticker) continue;
      const data = typeof body[kind] === 'string' && !isMediaRef(body[kind]) ? messagePhoto(body[kind]) : null;
      if (!data) continue;
      fallback ??= await hex(8);
      try {
        const ref = await withTimeout(storage.putMedia(mediaIdFor(body.clientId, kind, fallback), data), mediaTimeoutMs, putTimedOut());
        if (isMediaRef(ref)) next = { ...next, [kind]: ref };
      } catch { /* inline fallback; oversized writes fail in save() */ }
    }
    return next;
  }
  const api = async (path, options = {}) => (options.method === 'POST' && new URL(path, 'http://device.local').pathname === '/v1/messages' ? run(path, { ...options, body: await offloadMedia(options.body) }) : run(path, options));
  /** Renderable URI for a message's media: a Storage download URL for `zen-media:` refs; inline data URIs pass through. */
  api.media = async (ref) => {
    if (!isMediaRef(ref)) return typeof ref === 'string' ? ref : null;
    return typeof storage.getMedia === 'function' ? storage.getMedia(ref) : null;
  };
  async function handle(store, path, { token, method, body }) {
    const state = await load(store), url = new URL(path, 'http://device.local'), p = url.pathname;
    if (method === 'POST' && p === '/v1/session') {
      const provider = body?.provider === 'apple' || body?.provider === 'google' ? body.provider : null;
      const subject = typeof body?.subject === 'string' ? body.subject.trim() : '';
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!provider || subject.length < 4) fail('provider_subject_missing');
      let user = findByIdentity(state, provider, subject) || (email ? findByEmail(state, email) : null);
      if (user) { attachIdentity(user, provider, subject); if (email) user.email = email; if (body?.firstName && !user.firstName) user.firstName = firstName(body.firstName); }
      else user = { ...createState(), id: mintCode(state.users, provider, subject), provider, subject, identities: [{ provider, subject }], email, firstName: '', onboarded: false, pushToken: null, offsetMinutes: 0, contacts: [], pendingEffects: [] };
      user = absorbSelfDuplicate(state, user); state.users[user.id] = user;
      const sessionToken = await hex(24); state.sessions[sessionToken] = user.id;
      await commit(store, state, [user]); return { token: sessionToken, user: publicUser(user) };
    }
    let user = userFrom(state, token); if (!user) fail('sign_in_required');
    user = absorbSelfDuplicate(state, user);
    const offset = parseOffset(method === 'GET' ? url.searchParams.get('offset') : body?.offsetMinutes), priorOffset = user.offsetMinutes;
    if (offset !== null && offset !== priorOffset) {
      user.offsetMinutes = offset;
      const rezoned = rezone(user, offset);
      if (rezoned.state !== user) apply(user, rezoned);
    }
    if (method === 'GET' && p === '/v1/person') {
      const code = normalizeCode(url.searchParams.get('code')), found = isLookupCode(code) ? state.users[code] : null;
      if (!found || found.id === user.id) return { found: false };
      return { found: true, name: found.firstName || found.id };
    }
    // The 4s poll never writes: links and a new offset show in this response and are stored by the user's next write.
    if (method === 'GET' && p === '/v1/inbox') { linkIncomingContacts(state, user); return inbox(state, user); }
    if (method === 'POST' && p === '/v1/profile') {
      const nickname = firstName(body?.nickname); if (!nickname) fail('nickname_missing');
      user.firstName = nickname; user.onboarded = true; await commit(store, state, [user]); return { user: publicUser(user) };
    }
    if (method === 'POST' && p === '/v1/contacts') {
      const code = normalizeCode(body?.code);
      if (code && !isLookupCode(code)) fail('code_invalid');
      const found = isLookupCode(code) ? state.users[code] : null; if (!found || found.id === user.id) fail('person_not_found');
      sendFriendRequest(state, user, found); if (!user.contactId) user.contactId = found.id; return commitInbox(store, state, user, [found]);
    }
    if (method === 'POST' && p.startsWith('/v1/friend-request/')) {
      const accept = p.endsWith('/accept'), id = requirePersonId(body?.contactId), other = requirePendingIn(state, user, id);
      if (accept) { becomeFriends(state, user.id, other.id); user.contactId = other.id; if (!other.contactId) other.contactId = user.id; }
      else if (p.endsWith('/decline')) { user.contacts = rmContact(user.contacts, id); other.contacts = rmContact(other.contacts, user.id); if (user.contactId === id) user.contactId = user.contacts[0]?.id ?? null; }
      else fail('not_found');
      return commitInbox(store, state, user, [other]);
    }
    if (method === 'POST' && p === '/v1/open') {
      const id = normalizeCode(body?.contactId), match = isLookupCode(id) ? user.contacts.find((i) => normalizeCode(i.id) === id) : null;
      if (match) {
        const canonical = normalizeCode(match.id), touch = normalizeCode(user.contactId) !== canonical || match.id !== canonical;
        if (normalizeCode(user.contactId) !== canonical) user.contactId = canonical;
        if (match.id !== canonical) match.id = canonical;
        const seen = seenContact(user, canonical);
        if (seen.state !== user) apply(user, seen);
        else if (!touch) return inbox(state, user);
        return commitInbox(store, state, user);
      }
      return inbox(state, user);
    }
    if (method === 'POST' && p === '/v1/notify-all') {
      // Writes ONLY this contact's override; the commit's reconcile pushes any of their held messages now.
      const id = requirePersonId(body?.contactId), match = user.contacts.find((i) => normalizeCode(i.id) === id);
      if (!match || kind(match) !== 'active') fail('person_not_found');
      match.notifyAll = body?.on === true; delete match.notify; delete match.override; return commitInbox(store, state, user);
    }
    if (method === 'POST' && p === '/v1/messages') {
      const rid = normalizeCode(body?.contactId), recipient = isLookupCode(rid) ? state.users[rid] : null;
      if (!recipient || !isActive(user.contacts, recipient.id) || isBlocked(user, recipient.id) || isBlocked(recipient, user.id)) fail('person_not_found');
      const clientId = typeof body?.clientId === 'string' && body.clientId.length > 0 && body.clientId.length <= 48 ? body.clientId : '';
      if (clientId && (user.messages || []).some((m) => m.id === clientId)) return inbox(state, user);
      const before = (user.messages || []).length;
      const result = deliverMessage(user, recipient, { id: clientId || (await hex(8)), body: body?.body, photo: body?.photo, sticker: body?.sticker, intent: body?.intent, releaseAt: body?.releaseAt, now: Date.now() });
      adopt(user, result.sender);
      const outbox = apply(recipient, { state: result.recipient, effects: result.recipientEffects });
      if ((user.messages || []).length <= before) fail('message_invalid');
      linkIncomingContacts(state, recipient);
      await commit(store, state, [user, recipient]);
      if (typeof store.onDeliver === 'function') store.onDeliver(recipient, result.recipientEffects, outbox);
      return inbox(state, user);
    }
    if (method === 'POST' && p === '/v1/mode') return adoptCommitInbox(store, state, user, setMode(user, body?.mode));
    if (method === 'POST' && p === '/v1/schedule') return adoptCommitInbox(store, state, user, setSchedule(user, body?.dayHour, body?.dayMinute, Date.now(), user.offsetMinutes));
    if (method === 'POST' && (p === '/v1/push-token' || p === '/v1/effects/ack')) {
      if (p === '/v1/push-token') {
        const next = expoPushToken(body?.token);
        // One phone = one owner: a token re-registered by another account (account switch) leaves the old one.
        if (next) for (const other of Object.values(state.users)) if (other.id !== user.id && other.pushToken === next) other.pushToken = null;
        user.pushToken = next;
      }
      else Object.assign(user, ackEffects(user, body));
      return commitOk(store, state, [user]);
    }
    if (method === 'POST' && p === '/v1/shown') return adoptCommitInbox(store, state, user, shown(user));
    if (method === 'POST' && p === '/v1/account/delete') { purgeUser(state, user.id); return commitOk(store, state, []); }
    if (method === 'POST' && p === '/v1/block') { const id = requirePersonId(body?.contactId); if (!blockPair(state, user, id)) fail('person_not_found'); return commitInbox(store, state, user); }
    if (method === 'POST' && p === '/v1/report') {
      const id = requirePersonId(body?.contactId), other = state.users[id];
      if (!other || other.id === user.id) fail('person_not_found');
      const messageId = typeof body?.messageId === 'string' ? body.messageId.slice(0, 32) : null;
      if (messageId && !(user.messages || []).some((m) => m.id === messageId && m.contactId === id)) fail('person_not_found');
      state.reports = state.reports || []; state.reports.push({ id: await hex(8), reporterId: user.id, reportedId: id, messageId, at: Date.now() });
      return commitOk(store, state, [user]);
    }
    fail('not_found');
  }
  /** Scheduler entry point (server cron): release every due digest and collect stale outbox pushes.
   *  Idempotent: a digest is released at most once (digest.presented) and outbox ids dedupe retries. */
  api.tick = (now = Date.now(), { force = false } = {}) => transaction(async (store) => {
    const state = await load(store);
    // force: rewrite even if nothing is due, so a stale/missing schedule gate is rebuilt in the same commit.
    const queued = await commit(store, state, Object.values(state.users), { force });
    const retries = staleOutbox(state, now);
    if (retries.length && typeof store.onRetry === 'function') store.onRetry(retries);
    return { released: queued.map((q) => q.recipient.id), retried: retries.length };
  });
  return api;
}
