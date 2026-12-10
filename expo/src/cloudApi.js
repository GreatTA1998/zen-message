import { createDeviceApi } from './deviceApi.js';
import { sendExpoPushes } from './expoPush.js';
import { gateVerdict, nextDueAt } from './notifications/gate.js';
import { applyPushOutcome } from './notifications/outbox.js';
import { FIRESTORE_TIMEOUT_MS, withTimeout } from './timeout.js';
const PROJECT = 'project-z-e00fd', API_KEY = 'AIzaSyCMj9SsNMKDI9EezOzg_jowsYUOfaCbivc';
const STORE_KEY = 'zen-message.device';
const conflict = (error) => error?.code === 'FAILED_PRECONDITION' || error?.code === 'ABORTED';

/**
 * Firestore adapter. The whole app state is one JSON doc, written with an updateTime precondition
 * (optimistic transaction, 6 attempts) together with the scheduler gate doc (see notifications/gate.js),
 * both stamped with the same random `rev`. Pushes are sent only AFTER the commit, then their Expo outcome
 * is written back. `options` (host or root/project/apiKey/fetch/pushEndpoint) exist for the emulator; `authorization`
 * is a header value or an async provider of one (the host's service account, src/lib/serviceAccount.js);
 * `options.media` (createStorageMedia(...)) sends drawings/photos to Firebase Storage, absent → inline as before.
 */
export function createFirestoreStorage(docId = 'live', options = {}) {
  const project = options.project || PROJECT, apiKey = options.apiKey ?? API_KEY, fetchImpl = options.fetch || ((...a) => fetch(...a));
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : FIRESTORE_TIMEOUT_MS;
  const root = options.root || `${options.host || 'https://firestore.googleapis.com'}/v1`;
  const base = `${root}/projects/${project}/databases/%28default%29/documents`;
  const gateId = `${docId}-schedule`, docName = (id) => `projects/${project}/databases/(default)/documents/zenExpoState/${id}`;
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
  async function transactRaw(work) {
    let lastError = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const current = await readOrNull(`/zenExpoState/${docId}`);
      const updateTime = current?.updateTime || null;
      let next = current?.fields?.json?.stringValue ?? null;
      let dirty = false, nextState = null; const outbox = [];
      const result = await work({
        async getItem() { return next; },
        async setItem(_key, value, state) { next = value; nextState = state ?? null; dirty = true; },
        onDeliver(_recipient, _effects, entries) { if (Array.isArray(entries)) outbox.push(...entries); },
        onRetry(entries) { if (Array.isArray(entries)) outbox.push(...entries); },
      });
      if (!dirty) return { result, outbox };
      try {
        const rev = newRev();
        await firestore(':commit', { method: 'POST', body: { writes: [{ update: { name: docName(docId), fields: { json: { stringValue: next }, rev: { stringValue: rev } } }, currentDocument: updateTime ? { updateTime } : { exists: false } }, gateWrite(nextState, next, rev)] } });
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
  /** Cheap scheduler check: the gate doc (a few bytes) + only the state doc's `rev` field (field mask, no JSON). */
  async function gate(now) {
    const [g, meta] = await Promise.all([readOrNull(`/zenExpoState/${gateId}`), readOrNull(`/zenExpoState/${docId}?mask.fieldPaths=rev`)]);
    const at = g?.fields?.nextDueAt;
    const parsed = g ? { rev: g.fields?.rev?.stringValue, nextDueAt: at && 'integerValue' in at ? Number(at.integerValue) : null } : null;
    return gateVerdict({ hasState: Boolean(meta), gate: parsed, stateRev: meta?.fields?.rev?.stringValue }, now);
  }
  return {
    gate,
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
  /** Scheduler entry: skip the full state read unless the gate says work may be due (or can't be trusted). */
  api.gatedTick = async (now = Date.now()) => {
    const verdict = await storage.gate(now);
    if (verdict.skip) return { skipped: true, reason: verdict.reason, released: [], retried: 0, pushes: [] };
    const result = await api.tick(now, { force: verdict.force });
    return { ...result, skipped: false, reason: verdict.reason };
  };
  return api;
}
