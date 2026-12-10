import { createHash } from 'node:crypto';
import { createDeviceApi } from './deviceApi.js';
import { blobIndex, isLive, userFields } from './mailbox.js';
import { isLookupCode } from './people.js';
import { sendExpoPushes } from './expoPush.js';
import { applyPushOutcome } from './notifications/outbox.js';
import { FIRESTORE_TIMEOUT_MS, withTimeout } from './timeout.js';
const PROJECT = 'project-z-e00fd';
const conflict = (error) => error?.code === 'FAILED_PRECONDITION' || error?.code === 'ABORTED';
const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');
const value = (v) => (v == null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(value) } } : { mapValue: { fields: fieldsOf(v) } });
const fieldsOf = (object) => Object.fromEntries(Object.entries(object).map(([k, v]) => [k, value(v)]));
const decode = (v) => ('mapValue' in v ? decodeFields(v.mapValue.fields) : 'arrayValue' in v ? (v.arrayValue.values || []).map(decode)
  : 'integerValue' in v ? Number(v.integerValue) : 'nullValue' in v ? null : Object.values(v)[0]);
const decodeFields = (fields = {}) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decode(v)]));
const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
const filter = (field, op, v) => ({ fieldFilter: { field: { fieldPath: field }, op, value: value(v) } });
const STAMP = [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }];

/**
 * Firestore storage for deviceApi, one record per doc (mailbox.js): `transact(work, scope)` loads only what `scope`
 * names — the session user found by its hashed token, named people, a push token's holders (each with its live
 * messages), specific messages, the contacts' cards, or (`world`) everything — and commits only the docs the work
 * changed, each under its own updateTime precondition (6 attempts). Every written user doc, and the owner of every
 * written message, gets `updatedAt` = commit time: that is the inbox cursor. `read` scopes never write. Pushes are sent
 * after the commit and their outcomes recorded on just those users.
 *
 * `world` names the data set: `live` is the production collections; any other name lives under `zenWorlds/{world}/`
 * (previews, tests). `options.blob` is the old shared state doc (`zenExpoState/{blob}`) that installed app builds from
 * before the host API still write; `ingest` folds their additions in. `pushEndpoint` absent → pushes stay queued.
 */
export function createFirestoreStorage(world = 'live', options = {}) {
  const project = options.project || PROJECT, apiKey = options.apiKey ?? '', fetchImpl = options.fetch || ((...a) => fetch(...a));
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : FIRESTORE_TIMEOUT_MS;
  const root = `projects/${project}/databases/(default)/documents`, prefix = world === 'live' ? '' : `/zenWorlds/${world}`;
  const base = `${options.root || `${options.host || 'https://firestore.googleapis.com'}/v1`}/${root.replace('(default)', '%28default%29')}`;
  const name = (path) => `${root}${prefix}/${path}`, idOf = (doc) => doc.name.split('/').pop();
  const userDoc = (id) => `zenUsers/${id}`, messageDoc = (owner, id) => `zenMessages/${owner}_${id}`;
  const firestoreTimeout = () => { const e = new Error('firestore_timeout'); e.code = 'firestore_timeout'; return e; };
  async function firestore(path, { method = 'GET', body } = {}) {
    const sep = path.includes('?') ? '&' : '?';
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const work = (async () => {
      const authorization = typeof options.authorization === 'function' ? await options.authorization() : options.authorization;
      const response = await fetchImpl(`${base}${path}${apiKey ? `${sep}key=${apiKey}` : ''}`, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ac?.signal });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) { const error = new Error(payload.error?.message || payload.error?.status || 'request_failed'); error.code = payload.error?.status || 'request_failed'; error.status = response.status; throw error; }
      return payload;
    })();
    try { return await withTimeout(work, timeoutMs, firestoreTimeout()); }
    catch (error) { ac?.abort(); if (error?.name === 'AbortError') throw firestoreTimeout(); throw error; }
  }
  const get = async (path) => { try { return await firestore(`${prefix}/${path}`); } catch (error) { if (error.status === 404) return null; throw error; } };
  async function query(collectionId, filters = [], { fields } = {}) {
    const where = filters.length > 1 ? { compositeFilter: { op: 'AND', filters } } : filters[0];
    const structuredQuery = { from: [{ collectionId }], ...(where ? { where } : {}), ...(fields ? { select: { fields: fields.map((fieldPath) => ({ fieldPath })) } } : {}) };
    return (await firestore(`${prefix}:runQuery`, { method: 'POST', body: { structuredQuery } })).filter((row) => row.document).map((row) => row.document);
  }
  const commit = (writes) => firestore(':commit', { method: 'POST', body: { writes } });
  const precondition = (before) => (before ? { updateTime: before.updateTime } : { exists: false });
  const put = (path, fields, before) => ({ update: { name: name(path), fields: fieldsOf(fields) }, updateTransforms: STAMP, currentDocument: precondition(before) });
  const touch = (path) => ({ update: { name: name(path), fields: {} }, updateMask: { fieldPaths: [] }, updateTransforms: STAMP, currentDocument: { exists: true } });
  const remove = (path, before) => ({ delete: name(path), currentDocument: precondition(before) });

  async function load(scope) {
    const state = { users: {}, sessions: {}, reports: [], cards: {}, complete: Boolean(scope.world || (scope.read && scope.since === '')) };
    const snap = { state, users: new Map(), reports: new Map() };
    const take = (doc) => {
      const id = idOf(doc);
      if (!snap.users.has(id)) { snap.users.set(id, { updateTime: doc.updateTime, fields: decodeFields(doc.fields), messages: new Map() }); state.users[id] = { ...JSON.parse(doc.fields.json.stringValue), messages: [] }; }
      return id;
    };
    const add = (docs) => { for (const doc of docs) {
      const f = decodeFields(doc.fields), owner = snap.users.get(f.ownerId), m = JSON.parse(f.json);
      if (!owner || owner.messages.has(m.id)) continue;
      owner.messages.set(m.id, { updateTime: doc.updateTime, json: f.json, live: f.live }); state.users[f.ownerId].messages.push(m);
    } };
    if (scope.world) {
      const [users, messages, reports] = await Promise.all(['zenUsers', 'zenMessages', 'zenReports'].map((c) => query(c)));
      users.forEach(take); add(messages);
      for (const doc of reports) { snap.reports.set(idOf(doc), doc.updateTime); state.reports.push(JSON.parse(doc.fields.json.stringValue)); }
    }
    const [mine, people, holders] = await Promise.all([
      scope.token ? query('zenUsers', [filter('sessionKeys', 'ARRAY_CONTAINS', hashToken(scope.token))]) : [],
      Promise.all((scope.people || []).filter(isLookupCode).map((id) => get(userDoc(id)))),
      scope.pushToken ? query('zenUsers', [filter('pushToken', 'EQUAL', scope.pushToken)]) : [],
    ]);
    const me = mine[0] ? take(mine[0]) : null;
    [...people.filter(Boolean), ...holders].forEach(take);
    if (me) { state.sessions[scope.token] = me; state.cursor = snap.users.get(me).fields.updatedAt; }
    if (scope.world || !me) return snap;
    if (scope.read) {
      if (scope.since === undefined) return snap;
      if (scope.since && scope.since === state.cursor) { state.unchanged = true; return snap; }
      add(await query('zenMessages', [filter('ownerId', 'EQUAL', me), ...(scope.since ? [{ fieldFilter: { field: { fieldPath: 'updatedAt' }, op: 'GREATER_THAN', value: { timestampValue: scope.since } } }] : [])]));
    } else {
      const owners = [...snap.users.keys()];
      (await Promise.all(owners.map((id) => query('zenMessages', [filter('ownerId', 'EQUAL', id), ...(scope.history ? [] : [filter('live', 'EQUAL', true)])])))).forEach(add);
      add((await Promise.all((scope.messageIds || []).filter((id) => typeof id === 'string' && id).map((id) => get(messageDoc(me, id))))).filter(Boolean));
    }
    const cards = (state.users[me].contacts || []).map((c) => c.id).filter((id) => !state.users[id] && isLookupCode(id));
    for (const doc of await Promise.all(cards.map((id) => get(`${userDoc(id)}?mask.fieldPaths=card`)))) if (doc?.fields?.card) state.cards[idOf(doc)] = decode(doc.fields.card);
    return snap;
  }

  /** The writes that take the loaded snapshot to `next`, plus the contacts whose card of this user changed. */
  function diff(snap, next) {
    const writes = [], peers = new Set(), now = Date.now(), keys = {};
    for (const [token, id] of Object.entries(next.sessions || {})) if (snap.state.sessions[token] !== id) (keys[id] ??= []).push(hashToken(token));
    for (const [id, before] of snap.users) if (!next.users[id]) writes.push(remove(userDoc(id), before), ...[...before.messages].map(([mid, m]) => remove(messageDoc(id, mid), m)));
    for (const [id, user] of Object.entries(next.users)) {
      const before = snap.users.get(id), kept = new Set();
      let touched = false;
      for (const m of user.messages || []) {
        const was = before?.messages.get(m.id), json = JSON.stringify(m), live = isLive(user, m);
        kept.add(m.id);
        if (was?.json === json && was.live === live) continue;
        writes.push(put(messageDoc(id, m.id), { ownerId: id, json, live }, was)); touched = true;
      }
      for (const [mid, was] of before?.messages || []) if (!kept.has(mid)) { writes.push(remove(messageDoc(id, mid), was)); touched = true; }
      const fields = userFields(user, [...new Set([...(before?.fields.sessionKeys || []), ...(keys[id] || [])])], now);
      if (!before || Object.keys(fields).some((k) => canon(fields[k]) !== canon(before.fields[k]))) writes.push(put(userDoc(id), fields, before));
      else if (touched) writes.push(touch(userDoc(id)));
      if (before && canon(fields.card) !== canon(before.fields.card)) for (const c of user.contacts || []) if (!next.users[c.id]) peers.add(c.id);
    }
    const reports = new Set((next.reports || []).map((r) => r.id));
    for (const r of next.reports || []) if (!snap.reports.has(r.id)) writes.push(put(`zenReports/${r.id}`, { json: JSON.stringify(r) }, null));
    for (const [id, updateTime] of snap.reports) if (!reports.has(id)) writes.push(remove(`zenReports/${id}`, { updateTime }));
    return { writes, peers };
  }

  async function transactRaw(work, scope = {}, extra = []) {
    let lastError = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const snap = await load(scope), outbox = [];
      let next = null;
      const result = await work({
        async getItem() { return JSON.stringify(snap.state); },
        async setItem(_key, json, state) { if (scope.read) throw new Error('read_only'); next = state ?? JSON.parse(json); },
        onDeliver(_recipient, _effects, entries) { if (Array.isArray(entries)) outbox.push(...entries); },
        onRetry(entries) { if (Array.isArray(entries)) outbox.push(...entries); },
      });
      const { writes, peers } = next ? diff(snap, next) : { writes: [], peers: [] };
      if (!writes.length && !extra.length) return { result, outbox };
      try { await commit([...writes, ...extra]); }
      catch (error) { lastError = error; if (!conflict(error) || attempt === 5) throw error; continue; }
      // Contacts re-read a changed card on their next poll; a deleted contact just fails its own commit.
      await Promise.all([...peers].map((id) => commit([touch(userDoc(id))]).catch(() => {})));
      return { result, outbox };
    }
    throw lastError;
  }
  /** Send outbox pushes, then record outcomes on those users (best effort; unrecorded entries are retried by the cron). */
  async function flush(outbox) {
    if (!outbox.length || !options.pushEndpoint) return [];
    const sent = await sendExpoPushes(outbox.map((x) => x.message), fetchImpl, options.pushEndpoint);
    const results = sent.results.map((r) => ({ outboxId: outbox[r.index].outboxId, userId: outbox[r.index].userId, to: outbox[r.index].message.to, status: r.status, error: r.error }));
    for (const r of results) if (r.status !== 'ok' && typeof console !== 'undefined') console.warn(`[zen push] ${r.userId} ${r.outboxId}: ${r.status} ${r.error || ''}`);
    const people = [...new Set(results.map((r) => r.userId))];
    try {
      await transactRaw(async (store) => {
        const state = JSON.parse(await store.getItem());
        for (const id of people) if (state.users[id]) state.users[id] = applyPushOutcome(state.users[id], results.filter((r) => r.userId === id), Date.now());
        await store.setItem(null, null, state);
      }, { people });
    } catch { /* outcome not recorded → entry stays in outbox → the cron retries (collapse id dedupes) */ }
    return results;
  }
  /** Old app builds still write the shared blob. When it changed since the last pass, hand `absorb` its sessions that
   *  are new and the index of what was already copied (null = never: a full backfill), in one world transaction that
   *  also records the new index. */
  async function ingest(absorb) {
    if (!options.blob) return false;
    const [blob, mark] = await Promise.all([firestore(`/zenExpoState/${options.blob}`).catch((e) => (e.status === 404 ? null : Promise.reject(e))), get('zenMeta/ingest')]);
    if (!blob?.fields?.json || mark?.fields?.blobTime?.stringValue === blob.updateTime) return false;
    const data = JSON.parse(blob.fields.json.stringValue), previous = mark ? JSON.parse(mark.fields.index.stringValue) : null;
    const known = new Set(previous?.sessions || []);
    const sessions = Object.fromEntries(Object.entries(data.sessions || {}).filter(([token]) => !known.has(hashToken(token))));
    const marker = { update: { name: name('zenMeta/ingest'), fields: fieldsOf({ blobTime: blob.updateTime, index: JSON.stringify(blobIndex(data, hashToken)) }) }, currentDocument: precondition(mark) };
    await transactRaw((store) => absorb(store, { ...data, sessions }, previous), { world: true }, [marker]);
    return true;
  }
  return {
    ...(options.media ? { putMedia: (mediaId, dataUri) => options.media.put(mediaId, dataUri), getMedia: (ref) => options.media.url(ref) } : {}),
    async transact(work, scope) {
      const { result, outbox } = await transactRaw(work, scope);
      const pushes = await flush(outbox).catch(() => []);
      if (Array.isArray(result?.released)) result.pushes = pushes; // cron ticks report what was sent
      return result;
    },
    /** Users with cron work due by `now` (mailbox.js `dueAt`). */
    due: async (now) => (await query('zenUsers', [filter('dueAt', 'LESS_THAN_OR_EQUAL', Math.floor(now))], { fields: ['__name__'] })).map(idOf),
    ingest,
  };
}
export function createCloudApi(world = 'live', options) {
  return createDeviceApi(createFirestoreStorage(world, options));
}
