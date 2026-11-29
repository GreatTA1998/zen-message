import { applyPushOutcome, createDeviceApi, nextDueAt } from './deviceApi.js';
import { sendExpoPushes } from './expoPush.js';
const PROJECT = 'project-z-e00fd', API_KEY = 'AIzaSyCMj9SsNMKDI9EezOzg_jowsYUOfaCbivc';
const STORE_KEY = 'zen-message.device';
const conflict = (error) => error?.code === 'FAILED_PRECONDITION' || error?.code === 'ABORTED';

/**
 * Firestore REST store: the whole app state is one JSON document, written with an updateTime
 * precondition (optimistic transaction, 6 attempts). Pushes are sent only AFTER the commit succeeds,
 * then their Expo outcome is written back (delivered → removed from the user's push outbox).
 *
 * options.root / options.project / options.apiKey / options.fetch / options.pushEndpoint exist for the
 * Firestore emulator and tests; shipped builds use the defaults.
 */
export function createFirestoreStorage(docId = 'live', options = {}) {
  const project = options.project || PROJECT, apiKey = options.apiKey ?? API_KEY, fetchImpl = options.fetch || ((...a) => fetch(...a));
  const root = options.root || 'https://firestore.googleapis.com/v1';
  const base = `${root}/projects/${project}/databases/%28default%29/documents`;
  const name = `projects/${project}/databases/(default)/documents/zenExpoState/${docId}`;
  // Tiny scheduler gate, always written in the SAME commit as the state doc, both stamped with the same
  // fresh random `rev`. (updateTime can't be used: Firestore leaves it unchanged on a no-op write.) A state
  // write without the gate (old app builds, manual edits) drops/changes `rev` on the state doc → the gate no
  // longer matches → treated as stale → the scheduler falls back to a full read + rebuild.
  const gateId = `${docId}-schedule`;
  const gateName = `projects/${project}/databases/(default)/documents/zenExpoState/${gateId}`;
  const newRev = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  const gateWrite = (json, rev) => {
    let at = null;
    try { at = json ? nextDueAt(JSON.parse(json)) : null; } catch { at = Number.NEGATIVE_INFINITY; }
    // Unparseable state → "due now" (never later than the truth).
    const value = at === null ? { nullValue: null } : { integerValue: String(Number.isFinite(at) ? Math.floor(at) : 0) };
    return { update: { name: gateName, fields: { nextDueAt: value, rev: { stringValue: rev }, doc: { stringValue: docId } } } };
  };
  async function firestore(path, { method = 'GET', body } = {}) {
    const sep = path.includes('?') ? '&' : '?';
    const response = await fetchImpl(`${base}${path}${apiKey ? `${sep}key=${apiKey}` : ''}`, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(options.authorization ? { Authorization: options.authorization } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(payload.error?.status || 'request_failed'); error.code = payload.error?.status || 'request_failed'; error.status = response.status; throw error; }
    return payload;
  }
  async function transactRaw(work) {
    let lastError = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      let updateTime = null, next = null;
      try { const current = await firestore(`/zenExpoState/${docId}`); updateTime = current.updateTime || null; next = current.fields?.json?.stringValue ?? null; } catch (error) { if (error.status !== 404) throw error; }
      let dirty = false; const outbox = [];
      const result = await work({
        async getItem() { return next; },
        async setItem(_key, value) { next = value; dirty = true; },
        onDeliver(_recipient, _effects, entries) { if (Array.isArray(entries)) outbox.push(...entries); },
        onRetry(entries) { if (Array.isArray(entries)) outbox.push(...entries); },
      });
      if (!dirty) return { result, outbox };
      try {
        const rev = newRev();
        await firestore(':commit', { method: 'POST', body: { writes: [{ update: { name, fields: { json: { stringValue: next }, rev: { stringValue: rev } } }, currentDocument: updateTime ? { updateTime } : { exists: false } }, gateWrite(next, rev)] } });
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
        if (applyPushOutcome(state, results)) await store.setItem(STORE_KEY, JSON.stringify(state));
      });
    } catch { /* outcome not recorded → entry stays in outbox → scheduler retries (collapse id dedupes) */ }
    return results;
  }
  /** Cheap scheduler check: the gate doc (a few bytes) + only the state doc's `rev` field (field mask, no JSON).
   *  fresh=true only when the gate was written in the same commit as the current state doc. */
  async function gate() {
    const read = async (path) => { try { return await firestore(path); } catch (error) { if (error.status === 404) return null; throw error; } };
    const [g, meta] = await Promise.all([read(`/zenExpoState/${gateId}`), read(`/zenExpoState/${docId}?mask.fieldPaths=rev`)]);
    if (!meta) return { fresh: !g, nextDueAt: null, reason: 'no-state' };
    if (!g) return { fresh: false, nextDueAt: null, reason: 'missing' };
    const stateRev = meta.fields?.rev?.stringValue, gateRev = g.fields?.rev?.stringValue;
    if (!stateRev || stateRev !== gateRev) return { fresh: false, nextDueAt: null, reason: 'stale' };
    const f = g.fields?.nextDueAt;
    const at = f && 'integerValue' in f ? Number(f.integerValue) : null;
    return { fresh: true, nextDueAt: at, reason: 'fresh' };
  }
  return {
    gate,
    async transact(work) {
      const { result, outbox } = await transactRaw(work);
      const pushes = await flush(outbox).catch(() => []);
      if (result && typeof result === 'object' && !Array.isArray(result) && 'released' in result) result.pushes = pushes;
      return result;
    },
  };
}
export function createCloudApi(docId = 'live', options) {
  const storage = createFirestoreStorage(docId, options);
  const api = createDeviceApi(storage);
  /** Scheduler entry: skip the full state read unless the gate says work may be due (or can't be trusted). */
  api.gatedTick = async (now = Date.now()) => {
    const g = await storage.gate();
    if (g.fresh && (g.nextDueAt === null || now < g.nextDueAt)) return { skipped: true, reason: g.reason, nextDueAt: g.nextDueAt, released: [], retried: 0, pushes: [] };
    // Due, or gate missing/stale: full tick; force a write when the gate needs rebuilding.
    const result = await api.tick(now, { force: !g.fresh && g.reason !== 'no-state' });
    return { ...result, skipped: false, reason: g.reason };
  };
  return api;
}
