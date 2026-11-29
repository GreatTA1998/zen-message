import { applyPushOutcome, createDeviceApi } from './deviceApi.js';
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
        await firestore(':commit', { method: 'POST', body: { writes: [{ update: { name, fields: { json: { stringValue: next } } }, currentDocument: updateTime ? { updateTime } : { exists: false } }] } });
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
  return {
    async transact(work) {
      const { result, outbox } = await transactRaw(work);
      const pushes = await flush(outbox).catch(() => []);
      if (result && typeof result === 'object' && !Array.isArray(result) && 'released' in result) result.pushes = pushes;
      return result;
    },
  };
}
export const createCloudApi = (docId = 'live', options) => createDeviceApi(createFirestoreStorage(docId, options));
