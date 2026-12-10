import { createDeviceApi } from './deviceApi.js';
import { projectBlob } from './mailbox.js';
import { isLookupCode, normalizeCode } from './people.js';
import { sendExpoPushes } from './expoPush.js';
import { gateVerdict, nextDueAt } from './notifications/gate.js';
import { applyPushOutcome } from './notifications/outbox.js';
import { FIRESTORE_TIMEOUT_MS, withTimeout } from './timeout.js';
const PROJECT = 'project-z-e00fd', API_KEY = 'AIzaSyCMj9SsNMKDI9EezOzg_jowsYUOfaCbivc';
const STORE_KEY = 'zen-message.device';
const conflict = (error) => error?.code === 'FAILED_PRECONDITION' || error?.code === 'ABORTED';
const value = (v) => (v == null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(value) } } : { mapValue: { fields: fieldsOf(v) } });
const fieldsOf = (object) => Object.fromEntries(Object.entries(object).map(([k, v]) => [k, value(v)]));
const HOST_WRITER = { writer: { stringValue: 'host' } };

/**
 * Firestore adapter. The whole app state is one JSON doc, written with an updateTime precondition
 * (optimistic transaction, 6 attempts) together with the scheduler gate doc (see notifications/gate.js),
 * both stamped with the same random `rev`. Pushes are sent only AFTER the commit, then their Expo outcome
 * is written back. `options` (host or root/project/apiKey/fetch/pushEndpoint) exist for the emulator; `authorization`
 * is a header value or an async provider of one (the host's service account, src/lib/serviceAccount.js);
 * `options.media` (createStorageMedia(...)) sends drawings/photos to Firebase Storage, absent → inline as before.
 * `options.zenUsers` ({ hashToken }, host only): every commit also writes the `zenUsers/{id}` docs whose projection
 * (mailbox.js) changed and stamps `writer: "host"` on the blob. Installed apps replace the whole blob doc, which drops the
 * stamp; the next host transaction (the cron within a minute) then rewrites every user doc. One commit holds at most
 * 500 writes, so the blob must be split (S4) before it holds ~490 users.
 */
export function createFirestoreStorage(docId = 'live', options = {}) {
  const project = options.project || PROJECT, apiKey = options.apiKey ?? API_KEY, fetchImpl = options.fetch || ((...a) => fetch(...a));
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : FIRESTORE_TIMEOUT_MS;
  const root = options.root || `${options.host || 'https://firestore.googleapis.com'}/v1`;
  const base = `${root}/projects/${project}/databases/%28default%29/documents`;
  const users = options.zenUsers || null, docPath = (path) => `projects/${project}/databases/(default)/documents/${path}`;
  const gateId = `${docId}-schedule`, docName = (id) => docPath(`zenExpoState/${id}`);
  const newRev = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  /** `state` is the parsed doc when the caller passed it; writers that only pass the JSON (offload script,
   *  test seeds) get it parsed here; unparseable → due now, so the gate can never hide work. */
  const gateWrite = (state, json, rev) => {
    let at = 0;
    try { at = nextDueAt(state ?? JSON.parse(json), Date.now()); } catch { /* due now */ }
    const value = at === null ? { nullValue: null } : { integerValue: String(Math.floor(at)) };
    return { update: { name: docName(gateId), fields: { nextDueAt: value, rev: { stringValue: rev }, doc: { stringValue: docId } } } };
  };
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
  const readOrNull = async (path) => { try { return await firestore(path); } catch (error) { if (error.status === 404) return null; throw error; } };
  const hostWrote = (doc) => doc?.fields?.writer?.stringValue === 'host';
  /** zenUsers writes taking `prev` (blob JSON; undefined = unknown, so every existing doc is listed) to `next`. */
  async function userWrites(prev, next) {
    const now = Date.now(), project = (json) => new Map(json ? projectBlob(JSON.parse(json), { hashToken: users.hashToken, now }).users.map((u) => [u.id, u.fields]) : []);
    const before = prev === undefined ? new Map(((await firestore('/zenUsers?pageSize=1000&mask.fieldPaths=email')).documents || []).map((d) => [d.name.split('/').pop(), null])) : project(prev);
    const after = project(next);
    return [
      ...[...after].filter(([id, fields]) => JSON.stringify(fields) !== JSON.stringify(before.get(id))).map(([id, fields]) => ({ update: { name: docPath(`zenUsers/${id}`), fields: fieldsOf(fields) } })),
      ...[...before.keys()].filter((id) => !after.has(id)).map((id) => ({ delete: docPath(`zenUsers/${id}`) })),
    ];
  }
  async function transactRaw(work) {
    let lastError = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const current = await readOrNull(`/zenExpoState/${docId}`);
      const updateTime = current?.updateTime || null, prev = current?.fields?.json?.stringValue ?? null;
      let next = prev;
      let dirty = false, nextState = null; const outbox = [];
      const result = await work({
        async getItem() { return next; },
        async setItem(_key, value, state) { next = value; nextState = state ?? null; dirty = true; },
        onDeliver(_recipient, _effects, entries) { if (Array.isArray(entries)) outbox.push(...entries); },
        onRetry(entries) { if (Array.isArray(entries)) outbox.push(...entries); },
      });
      const heal = Boolean(users && current && !hostWrote(current));
      if (!dirty && !heal) return { result, outbox };
      try {
        const rev = newRev(), currentDocument = updateTime ? { updateTime } : { exists: false };
        const blob = dirty
          ? [{ update: { name: docName(docId), fields: { json: { stringValue: next }, rev: { stringValue: rev }, ...(users ? HOST_WRITER : {}) } }, currentDocument }, gateWrite(nextState, next, rev)]
          : [{ update: { name: docName(docId), fields: HOST_WRITER }, updateMask: { fieldPaths: ['writer'] }, currentDocument }];
        await firestore(':commit', { method: 'POST', body: { writes: [...blob, ...(users ? await userWrites(heal ? undefined : prev, next) : [])] } });
        return { result, outbox };
      } catch (error) { lastError = error; if (!conflict(error) || attempt === 5) throw error; outbox.length = 0; }
    }
    throw lastError;
  }
  /** Send outbox pushes, then record outcomes (best effort; anything not recorded is retried by the scheduler). */
  async function flush(outbox) {
    if (!outbox.length) return [];
    const sent = await sendExpoPushes(outbox.map((x) => x.message), fetchImpl, options.pushEndpoint);
    const results = sent.results.map((r) => ({ outboxId: outbox[r.index].outboxId, userId: outbox[r.index].userId, to: outbox[r.index].message.to, status: r.status, error: r.error }));
    for (const r of results) if (r.status !== 'ok' && typeof console !== 'undefined') console.warn(`[zen push] ${r.userId} ${r.outboxId}: ${r.status} ${r.error || ''}`);
    try {
      await transactRaw(async (store) => {
        const raw = await store.getItem(STORE_KEY); if (!raw) return;
        const state = JSON.parse(raw);
        let changed = false;
        for (const [id, user] of Object.entries(state.users || {})) {
          const next = applyPushOutcome(user, results.filter((r) => r.userId === id), Date.now());
          if (next !== user) { state.users[id] = next; changed = true; }
        }
        if (changed) await store.setItem(STORE_KEY, JSON.stringify(state), state);
      });
    } catch { /* outcome not recorded → entry stays in outbox → scheduler retries (collapse id dedupes) */ }
    return results;
  }
  /** Cheap scheduler check: the gate doc (a few bytes) + only the state doc's `rev`/`writer` fields (field mask, no JSON).
   *  An installed app wrote last → tick anyway, so that transaction heals zenUsers. */
  async function gate(now) {
    const [g, meta] = await Promise.all([readOrNull(`/zenExpoState/${gateId}`), readOrNull(`/zenExpoState/${docId}?mask.fieldPaths=rev&mask.fieldPaths=writer`)]);
    const at = g?.fields?.nextDueAt;
    const parsed = g ? { rev: g.fields?.rev?.stringValue, nextDueAt: at && 'integerValue' in at ? Number(at.integerValue) : null } : null;
    const verdict = gateVerdict({ hasState: Boolean(meta), gate: parsed, stateRev: meta?.fields?.rev?.stringValue }, now);
    return users && meta && !hostWrote(meta) ? { ...verdict, skip: false, reason: 'heal' } : verdict;
  }
  /** `GET /v1/person` from zenUsers: the caller's session-hash query and the looked-up user doc, in parallel, never the
   *  blob. null = can't answer here (session not in zenUsers yet, or no such user doc) → the blob decides. */
  async function person(token, rawCode) {
    const code = normalizeCode(rawCode), where = { fieldFilter: { field: { fieldPath: 'sessionKeys' }, op: 'ARRAY_CONTAINS', value: { stringValue: users.hashToken(token) } } };
    const [rows, found] = await Promise.all([
      firestore(':runQuery', { method: 'POST', body: { structuredQuery: { from: [{ collectionId: 'zenUsers' }], where, select: { fields: [{ fieldPath: '__name__' }] }, limit: 1 } } }),
      isLookupCode(code) ? readOrNull(`/zenUsers/${code}?mask.fieldPaths=json`) : null,
    ]);
    const me = rows.find((row) => row.document)?.document.name.split('/').pop();
    if (!me) return null;
    if (!isLookupCode(code) || code === me) return { found: false };
    return found ? { found: true, name: JSON.parse(found.fields.json.stringValue).firstName || code } : null;
  }
  return {
    gate,
    ...(users ? { person } : {}),
    ...(options.media ? { putMedia: (mediaId, dataUri) => options.media.put(mediaId, dataUri), getMedia: (ref) => options.media.url(ref) } : {}),
    async transact(work) {
      const { result, outbox } = await transactRaw(work);
      const pushes = await flush(outbox).catch(() => []);
      if (Array.isArray(result?.released)) result.pushes = pushes; // scheduler ticks report what was sent
      return result;
    },
  };
}
export function createCloudApi(docId = 'live', options) {
  const storage = createFirestoreStorage(docId, options);
  const api = createDeviceApi(storage);
  if (storage.person) api.person = storage.person;
  /** Scheduler entry: skip the full state read unless the gate says work may be due (or can't be trusted). */
  api.gatedTick = async (now = Date.now()) => {
    const verdict = await storage.gate(now);
    if (verdict.skip) return { skipped: true, reason: verdict.reason, released: [], retried: 0, pushes: [] };
    const result = await api.tick(now, { force: verdict.force });
    return { ...result, skipped: false, reason: verdict.reason };
  };
  return api;
}
