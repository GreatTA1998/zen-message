import { decodeDataUri, isMediaRef, mediaPath, mediaPathOf, mediaRef } from './mediaRef.js';
export const STORAGE_BUCKET = 'project-z-e00fd.appspot.com';
const HOST = 'https://firebasestorage.googleapis.com';
const storageError = (status, payload) => { const e = new Error(payload?.error?.message || `storage_${status}`); e.code = `storage_${status}`; e.status = status; return e; };

/**
 * Firebase Storage over REST (works the same on iOS, Android, web and Node).
 * `auth()` → { uid, token } for the current Firebase user (or null). Rules: storage.rules.
 */
export function createStorageMedia({ bucket = STORAGE_BUCKET, host = HOST, auth, fetchImpl = (...a) => fetch(...a) } = {}) {
  const base = `${host}/v0/b/${bucket}/o`;
  const headers = (token, extra = {}) => (token ? { ...extra, Authorization: `Firebase ${token}` } : extra);
  const urls = new Map();
  async function json(response) { const payload = await response.json().catch(() => ({})); if (!response.ok) throw storageError(response.status, payload); return payload; }
  const urlFor = (path, meta) => { const t = String(meta?.downloadTokens || '').split(',')[0]; return t ? `${base}/${encodeURIComponent(path)}?alt=media&token=${t}` : null; };
  return {
    /** Upload one data URI; returns its `zen-media:` ref. Same mediaId → same object (overwrite). */
    async put(mediaId, dataUri) {
      const decoded = decodeDataUri(dataUri); if (!decoded) throw storageError(400, { error: { message: 'media_invalid' } });
      const who = await auth?.(); if (!who?.uid || !who?.token) throw storageError(401, { error: { message: 'storage_auth_unavailable' } });
      const path = mediaPath(who.uid, mediaId, decoded.mime); if (!path) throw storageError(400, { error: { message: 'media_invalid' } });
      const meta = await json(await fetchImpl(`${base}?name=${encodeURIComponent(path)}`, { method: 'POST', headers: headers(who.token, { 'Content-Type': decoded.mime }), body: decoded.bytes }));
      const url = urlFor(path, meta); if (url) urls.set(path, url);
      return mediaRef(path);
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
