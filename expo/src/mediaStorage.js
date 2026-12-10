import { messagePhoto } from './delivery.js';
import { decodeDataUri, isMediaRef, mediaIdFor, mediaPath, mediaPathOf, mediaRef } from './mediaRef.js';
import { STORAGE_PUT_TIMEOUT_MS, withTimeout } from './timeout.js';
export const STORAGE_BUCKET = 'project-z-e00fd.appspot.com';
const HOST = 'https://firebasestorage.googleapis.com';
const storageError = (status, payload) => { const e = new Error(payload?.error?.message || `storage_${status}`); e.code = `storage_${status}`; e.status = status; return e; };

/** RN fetch (iOS/Android) can hang or drop a raw Uint8Array body; Blob/ArrayBuffer work on those and on web. */
function requestBody(bytes, mime) {
  if (typeof Blob === 'function') {
    try { return new Blob([bytes], { type: mime }); } catch { /* fall through */ }
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

/**
 * Move a message's drawing/photo to Storage before the state write, so the state doc only grows by a short ref.
 * A hung or failed put (412, timeout, no auth) falls back to inline; save() rejects inline media that would push the
 * doc over Firestore's 1 MiB field cap (message_invalid, permanent).
 */
export async function offloadMedia(body, put, timeoutMs = STORAGE_PUT_TIMEOUT_MS) {
  if (typeof put !== 'function' || !body || typeof body !== 'object') return body;
  let next = body, fallback = null;
  for (const kind of ['sticker', 'photo']) {
    if (kind === 'photo' && body.sticker) continue;
    const data = typeof body[kind] === 'string' && !isMediaRef(body[kind]) ? messagePhoto(body[kind]) : null;
    if (!data) continue;
    fallback ??= `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    try {
      const ref = await withTimeout(put(mediaIdFor(body.clientId, kind, fallback), data), timeoutMs, storageError(408, { error: { message: 'storage_timeout' } }));
      if (isMediaRef(ref)) next = { ...next, [kind]: ref };
    } catch { /* inline fallback */ }
  }
  return next;
}

/**
 * Firebase Storage over REST (works the same on iOS, Android, web and Node).
 * `auth()` → { uid, token } for the current Firebase user (or null). Rules: storage.rules.
 */
export function createStorageMedia({ bucket = STORAGE_BUCKET, host = HOST, auth, fetchImpl = (...a) => fetch(...a), timeoutMs = STORAGE_PUT_TIMEOUT_MS } = {}) {
  const base = `${host}/v0/b/${bucket}/o`;
  const headers = (token, extra = {}) => (token ? { ...extra, Authorization: `Firebase ${token}` } : extra);
  const urls = new Map();
  async function json(response) { const payload = await response.json().catch(() => ({})); if (!response.ok) throw storageError(response.status, payload); return payload; }
  const urlFor = (path, meta) => { const t = String(meta?.downloadTokens || '').split(',')[0]; return t ? `${base}/${encodeURIComponent(path)}?alt=media&token=${t}` : null; };
  return {
    /** Upload one data URI; returns its `zen-media:` ref. Same mediaId → same object (overwrite). */
    async put(mediaId, dataUri) {
      const ac = typeof AbortController === 'function' ? new AbortController() : null;
      const work = (async () => {
        const decoded = decodeDataUri(dataUri); if (!decoded) throw storageError(400, { error: { message: 'media_invalid' } });
        const who = await auth?.(); if (!who?.uid || !who?.token) throw storageError(401, { error: { message: 'storage_auth_unavailable' } });
        const path = mediaPath(who.uid, mediaId, decoded.mime); if (!path) throw storageError(400, { error: { message: 'media_invalid' } });
        const meta = await json(await fetchImpl(`${base}?name=${encodeURIComponent(path)}`, { method: 'POST', headers: headers(who.token, { 'Content-Type': decoded.mime }), body: requestBody(decoded.bytes, decoded.mime), signal: ac?.signal }));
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
