import { createDeviceApi } from './deviceApi.js';
const PROJECT = 'project-z-e00fd', API_KEY = 'AIzaSyCMj9SsNMKDI9EezOzg_jowsYUOfaCbivc';
const HOST = 'https://firestore.googleapis.com';
const MEDIA_PREFIX = 'media-';
function client({ host = HOST, project = PROJECT } = {}) {
  const root = `${host}/v1/projects/${project}/databases/%28default%29/documents`;
  const prefix = `projects/${project}/databases/(default)/documents/zenExpoState`;
  async function firestore(path, { method = 'GET', body } = {}) {
    const response = await fetch(`${root}${path}${path.includes('?') ? '&' : '?'}key=${API_KEY}`, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(payload.error?.message || payload.error?.status || 'request_failed'); error.code = payload.error?.status || 'request_failed'; error.status = response.status; throw error; }
    return payload;
  }
  return { firestore, docName: (id) => `${prefix}/${id}` };
}
const conflict = (error) => error?.code === 'FAILED_PRECONDITION' || error?.code === 'ABORTED';
async function sendPushes(queued) {
  if (!queued.length) return;
  try { const { pushesFor, sendExpoPushes } = await import('./expoPush.js'); const messages = queued.flatMap((item) => pushesFor(item.effects, item.recipient?.pushToken)); if (messages.length) await sendExpoPushes(messages); } catch { /* inbox refresh */ }
}
export function createFirestoreStorage(docId = 'live', options = {}) {
  const { firestore, docName } = client(options), name = docName(docId);
  return {
    /** One doc per drawing/photo (each well under the 1 MiB doc limit); the shared state doc keeps only a ref. */
    async putMedia(id, dataUri) {
      await firestore(':commit', { method: 'POST', body: { writes: [{ update: { name: docName(`${MEDIA_PREFIX}${id}`), fields: { data: { stringValue: dataUri } } } }] } });
    },
    async getMedia(id) {
      try { const doc = await firestore(`/zenExpoState/${MEDIA_PREFIX}${id}`); return doc.fields?.data?.stringValue ?? null; } catch (error) { if (error.status === 404) return null; throw error; }
    },
    async transact(work) {
      let lastError = null;
      for (let attempt = 0; attempt < 6; attempt += 1) {
        let updateTime = null, next = null;
        try { const current = await firestore(`/zenExpoState/${docId}`); updateTime = current.updateTime || null; next = current.fields?.json?.stringValue ?? null; } catch (error) { if (error.status !== 404) throw error; }
        let dirty = false; const queued = [];
        const result = await work({ async getItem() { return next; }, async setItem(_key, value) { next = value; dirty = true; }, onDeliver(recipient, effects) { queued.push({ recipient, effects }); } });
        if (!dirty) return result;
        try {
          await firestore(':commit', { method: 'POST', body: { writes: [{ update: { name, fields: { json: { stringValue: next } } }, currentDocument: updateTime ? { updateTime } : { exists: false } }] } });
          await sendPushes(queued); return result;
        } catch (error) { lastError = error; if (!conflict(error) || attempt === 5) throw error; }
      }
      throw lastError;
    },
  };
}
export const createCloudApi = (docId = 'live', options) => createDeviceApi(createFirestoreStorage(docId, options));