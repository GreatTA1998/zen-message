import { decodeDataUri, isMediaRef, mediaIdFor, mediaPath, mediaPathOf, mediaRef } from './mediaRef.js';
import { messagePhoto } from './delivery.js';
import { STORAGE_PUT_TIMEOUT_MS, withTimeout } from './timeout.js';
export const STORAGE_BUCKET = 'project-z-e00fd.appspot.com';
const HOST = 'https://firebasestorage.googleapis.com';
/** Same flag as Auth/Firestore. REST client, so this is the Storage emulator host rather than connectStorageEmulator. */
export function storageHost(env = process.env) {
  if (env.EXPO_PUBLIC_FIREBASE_EMULATOR !== '1') return HOST;
  const emu = env.EXPO_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199';
  return emu.startsWith('http') ? emu : `http://${emu}`;
}
const storageError = (status, payload) => { const e = new Error(payload?.error?.message || `storage_${status}`); e.code = `storage_${status}`; e.status = status; return e; };

/**
 * Refs-only media offload for Firestore-direct sends: uploads inline data URIs and returns zen-media refs.
 * Throws on failure (no inline fallback — the shared blob path kept that; P6 deletes api.js's copy).
 */
export async function offloadMedia(body, { put } = {}) {
  if (typeof put !== 'function' || !body || typeof body !== 'object') return body;
  let next = body;
  for (const kind of ['sticker', 'photo']) {
    if (kind === 'photo' && body.sticker) continue;
    const data = typeof body[kind] === 'string' && !isMediaRef(body[kind]) ? messagePhoto(body[kind]) : null;
    if (!data) continue;
    const id = mediaIdFor(body.clientId, kind);
    if (!id) throw storageError(400, { error: { message: 'media_invalid' } });
    const ref = await put(id, data);
    if (!isMediaRef(ref)) throw storageError(400, { error: { message: 'media_invalid' } });
    next = { ...next, [kind]: ref };
  }
  return next;
}

/** Download URL for a zen-media ref (or pass-through for inline/legacy). */
export async function mediaUri(ref, { url } = {}) {
  if (!isMediaRef(ref)) return typeof ref === 'string' ? ref : null;
  if (typeof url !== 'function') return null;
  return url(ref);
}

/** RN fetch (iOS/Android) can hang or drop a raw Uint8Array body; Blob/ArrayBuffer work on those and on web. */
function requestBody(bytes, mime) {
  if (typeof Blob === 'function') {
    try { return new Blob([bytes], { type: mime }); } catch { /* fall through */ }
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

/**
 * Firebase Storage over REST (works the same on iOS, Android, web and Node).
 * `auth()` → { uid, token } for the current Firebase user (or null). Rules: storage.rules.
 */
export function createStorageMedia({ bucket = STORAGE_BUCKET, host = storageHost(), auth, fetchImpl = (...a) => fetch(...a), timeoutMs = STORAGE_PUT_TIMEOUT_MS } = {}) {
  const base = `${host}/v0/b/${bucket}/o`;
  const headers = (token, extra = {}) => (token ? { ...extra, Authorization: `Firebase ${token}` } : extra);
  const urls = new Map();
  async function json(response) { const payload = await response.json().catch(() => ({})); if (!response.ok) { if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('storage', response.status, payload?.error?.message || ''); throw storageError(response.status, payload); } return payload; }
  const urlFor = (path, meta) => { const t = String(meta?.downloadTokens || '').split(',')[0]; return t ? `${base}/${encodeURIComponent(path)}?alt=media&token=${t}` : null; };
  return {
    /** Upload one data URI; returns its `zen-media:` ref. Same mediaId → same object (overwrite). */
    async put(mediaId, dataUri) {
      const ac = typeof AbortController === 'function' ? new AbortController() : null;
      const work = (async () => {
        const decoded = decodeDataUri(dataUri); if (!decoded) throw storageError(400, { error: { message: 'media_invalid' } });
        const who = await auth?.(); if (!who?.uid || !who?.token) throw storageError(401, { error: { message: 'storage_auth_unavailable' } });
        const path = mediaPath(who.uid, mediaId, decoded.mime); if (!path) throw storageError(400, { error: { message: 'media_invalid' } });
        const response = await fetchImpl(`${base}?name=${encodeURIComponent(path)}`, { method: 'POST', headers: headers(who.token, { 'Content-Type': decoded.mime }), body: requestBody(decoded.bytes, decoded.mime), signal: ac?.signal });
        const meta = await json(response);
        const url = urlFor(path, meta); if (url) urls.set(path, url);
        return mediaRef(path);
      })();
      try { return await withTimeout(work, timeoutMs, storageError(408, { error: { message: 'storage_timeout' } })); }
      catch (error) { ac?.abort(); throw error; }
    },
    /** Download URL for a ref (cached). Inline data URIs pass through. */
    async url(ref) {
      if (!isMediaRef(ref)) return typeof ref === 'string' ? ref : null;
      const path = mediaPathOf(ref);
      if (urls.has(path)) return urls.get(path);
      const who = await auth?.();
      const response = await fetchImpl(`${base}/${encodeURIComponent(path)}`, { headers: headers(who?.token) });
      if (response.status === 404) return null;
      const url = urlFor(path, await json(response)); if (url) urls.set(path, url);
      return url;
    },
  };
}
