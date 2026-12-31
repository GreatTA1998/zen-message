import { decodeDataUri, isMediaRef, mediaIdFor, mediaPath, mediaPathOf, mediaRef, anyMediaPathOf, audioMediaPath, audioMediaRef, blobMediaPath, blobMediaRef, isAnyMediaRef, isAttachmentRef, isAudioMediaRef, resolveAudioType } from './mediaRef.js';
import { AUDIO_MAX_BYTES, sanitizeAudioFileName } from './audioFiles.js';
import { FILE_MAX_BYTES, storedAttachmentKind, storedExtFor, storedMimeFor } from './attachments.js';
import { messagePhoto } from './delivery.js';
import { STORAGE_PUT_TIMEOUT_MS, withTimeout } from './timeout.js';
import { peekMediaUri, rememberMediaUpload, rememberMediaUrl } from './mediaCache.js';
export const STORAGE_BUCKET = 'project-z-e00fd.appspot.com';
const HOST = 'https://firebasestorage.googleapis.com';
export function storageHost(env = process.env) {
  if (env.EXPO_PUBLIC_FIREBASE_EMULATOR !== '1') return HOST;
  const emu = env.EXPO_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199';
  return emu.startsWith('http') ? emu : `http://${emu}`;
}
const storageError = (status, payload) => { const e = new Error(payload?.error?.message || `storage_${status}`); e.code = `storage_${status}`; e.status = status; return e; };

export async function offloadMedia(body, { put, putFile } = {}) {
  if (!body || typeof body !== 'object') return body;
  let next = body;
  if (typeof put === 'function') {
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
  }
  if (typeof putFile === 'function' && body.file && typeof body.file === 'object' && !body.sticker && !body.photo && !isAttachmentRef(body.file.ref)) {
    const id = mediaIdFor(body.clientId, 'file');
    if (!id) throw storageError(400, { error: { message: 'media_invalid' } });
    const uploaded = await putFile(id, body.file);
    const ref = typeof uploaded === 'string' ? uploaded : uploaded?.ref;
    if (!isAttachmentRef(ref)) throw storageError(400, { error: { message: 'media_invalid' } });
    const kind = storedAttachmentKind(body.file);
    const size = Number(uploaded?.size ?? body.file.size);
    const duration = Number(body.file.duration);
    let meta;
    if (kind === 'audio') {
      const resolved = resolveAudioType(body.file.mime || body.file.mimeType, body.file.name || body.file.uri);
      meta = { name: sanitizeAudioFileName(body.file.name, resolved?.ext || 'm4a'), mime: resolved?.mime || body.file.mime };
    } else {
      meta = { name: sanitizeAudioFileName(body.file.name, 'bin'), mime: String(body.file.mime || body.file.mimeType || (kind === 'video' ? 'video/mp4' : 'application/octet-stream')).slice(0, 120) };
    }
    const cap = kind === 'audio' ? AUDIO_MAX_BYTES : FILE_MAX_BYTES;
    next = {
      ...next,
      file: {
        ref,
        ...meta,
        ...(Number.isInteger(size) && size > 0 && size <= cap ? { size } : {}),
        ...(Number.isFinite(duration) && duration > 0 && duration <= 86400 ? { duration } : {}),
      },
    };
  }
  return next;
}

export async function mediaUri(ref, { url } = {}) {
  if (!isAnyMediaRef(ref)) return typeof ref === 'string' ? ref : null;
  if (typeof url !== 'function') return null;
  return url(ref);
}

function requestBody(bytes, mime) {
  if (typeof Blob === 'function') {
    try { return new Blob([bytes], { type: mime }); } catch { /* fall through */ }
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

async function readLocalFileBody(fileInput, fetchImpl, signal) {
  if (fileInput?.file && typeof fileInput.file === 'object') {
  return { body: fileInput.file, size: Number(fileInput.file.size) || Number(fileInput.size) || 0 };
  }
  if (typeof fileInput?.uri !== 'string' || !fileInput.uri) {
    throw storageError(400, { error: { message: 'media_invalid' } });
  }
  const resp = await fetchImpl(fileInput.uri, { signal });
  if (resp && resp.ok === false) throw storageError(resp.status || 400, { error: { message: 'media_read_failed' } });
  if (typeof resp?.blob === 'function') {
    const blob = await resp.blob();
    return { body: blob, size: Number(blob?.size) || Number(fileInput.size) || 0 };
  }
  if (typeof resp?.arrayBuffer === 'function') {
    const buf = await resp.arrayBuffer();
    return { body: buf, size: buf.byteLength || Number(fileInput.size) || 0 };
  }
  throw storageError(400, { error: { message: 'media_read_failed' } });
}

export function createStorageMedia({ bucket = STORAGE_BUCKET, host = storageHost(), auth, fetchImpl = (...a) => fetch(...a), timeoutMs = STORAGE_PUT_TIMEOUT_MS } = {}) {
  const base = `${host}/v0/b/${bucket}/o`;
  const headers = (token, extra = {}) => (token ? { ...extra, Authorization: `Firebase ${token}` } : extra);
  const urls = new Map();
  async function json(response) { const payload = await response.json().catch(() => ({})); if (!response.ok) throw storageError(response.status, payload); return payload; }
  const urlFor = (path, meta) => { const t = String(meta?.downloadTokens || '').split(',')[0]; return t ? `${base}/${encodeURIComponent(path)}?alt=media&token=${t}` : null; };
async function resumableUpload(path, mime, uploadBody, signal) {
    const who = await auth?.(); if (!who?.uid || !who?.token) throw storageError(401, { error: { message: 'storage_auth_unavailable' } });
    const start = await fetchImpl(`${base}?name=${encodeURIComponent(path)}`, { method: 'POST', headers: headers(who.token, { 'Content-Type': 'application/json', 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Type': mime }), body: JSON.stringify({ contentType: mime }), signal });
    if (!start.ok) await json(start);
    const uploadUrl = start.headers?.get?.('x-goog-upload-url');
    if (!uploadUrl) throw storageError(start.status || 502, { error: { message: 'storage_upload_url' } });
    const meta = await json(await fetchImpl(uploadUrl, { method: 'POST', headers: { 'X-Goog-Upload-Command': 'upload, finalize', 'X-Goog-Upload-Offset': '0' }, body: uploadBody, signal }));
    const url = urlFor(path, meta); if (url) urls.set(path, url);
    return { url, meta };
  }
  return {
    async put(mediaId, dataUri) {
      const ac = typeof AbortController === 'function' ? new AbortController() : null;
      const work = (async () => {
        const decoded = decodeDataUri(dataUri); if (!decoded) throw storageError(400, { error: { message: 'media_invalid' } });
        const who = await auth?.(); if (!who?.uid || !who?.token) throw storageError(401, { error: { message: 'storage_auth_unavailable' } });
        const path = mediaPath(who.uid, mediaId, decoded.mime); if (!path) throw storageError(400, { error: { message: 'media_invalid' } });
        const start = await fetchImpl(`${base}?name=${encodeURIComponent(path)}`, { method: 'POST', headers: headers(who.token, { 'Content-Type': 'application/json', 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Type': decoded.mime }), body: JSON.stringify({ contentType: decoded.mime }), signal: ac?.signal });
        if (!start.ok) await json(start);
        const uploadUrl = start.headers?.get?.('x-goog-upload-url');
        if (!uploadUrl) throw storageError(start.status || 502, { error: { message: 'storage_upload_url' } });
        const meta = await json(await fetchImpl(uploadUrl, { method: 'POST', headers: { 'X-Goog-Upload-Command': 'upload, finalize', 'X-Goog-Upload-Offset': '0' }, body: requestBody(decoded.bytes, decoded.mime), signal: ac?.signal }));
        const url = urlFor(path, meta); if (url) urls.set(path, url);
        const ref = mediaRef(path);
        // Own upload: keep small drawings locally right away so they show instantly and offline.
        try { rememberMediaUpload(ref, dataUri, url); } catch { /* cache is best-effort */ }
        return ref;
      })();
      try { return await withTimeout(work, timeoutMs, storageError(408, { error: { message: 'storage_timeout' } })); }
      catch (error) { ac?.abort(); throw error; }
    },
    async putFile(mediaId, fileInput) {
      const ac = typeof AbortController === 'function' ? new AbortController() : null;
      const work = (async () => {
        const kind = storedAttachmentKind(fileInput);
        let path, uploadMime, resolved = null;
        const who = await auth?.(); if (!who?.uid || !who?.token) throw storageError(401, { error: { message: 'storage_auth_unavailable' } });
        if (kind === 'audio') {
          resolved = resolveAudioType(fileInput?.mime || fileInput?.mimeType, fileInput?.name || fileInput?.uri);
          if (!resolved) throw storageError(400, { error: { message: 'media_invalid' } });
          path = audioMediaPath(who.uid, mediaId, resolved.mime, fileInput?.name);
          uploadMime = resolved.mime;
        } else {
          const name = fileInput?.name || fileInput?.uri;
          path = blobMediaPath(who.uid, mediaId, storedExtFor(kind, fileInput?.mime || fileInput?.mimeType, name));
          uploadMime = storedMimeFor(kind, fileInput?.mime || fileInput?.mimeType, name);
        }
        if (!path) throw storageError(400, { error: { message: 'media_invalid' } });
        const { body: uploadBody, size } = await readLocalFileBody(fileInput, fetchImpl, ac?.signal);
        if (size > (kind === 'audio' ? AUDIO_MAX_BYTES : FILE_MAX_BYTES)) throw storageError(413, { error: { message: 'file_too_large' } });
        const { url } = await resumableUpload(path, uploadMime, uploadBody, ac?.signal);
        const ref = kind === 'audio' ? audioMediaRef(path) : blobMediaRef(path);
        if (url) { try { rememberMediaUrl(ref, url); } catch { /* cache is best-effort */ } }
        return { ref, size: Number.isInteger(size) && size > 0 ? size : undefined };
      })();
      try { return await withTimeout(work, Math.max(timeoutMs, 60_000), storageError(408, { error: { message: 'storage_timeout' } })); }
      catch (error) { ac?.abort(); throw error; }
    },
    async url(ref) {
      if (!isAnyMediaRef(ref)) return typeof ref === 'string' ? ref : null;
      const path = anyMediaPathOf(ref);
      if (urls.has(path)) return urls.get(path);
      const cached = peekMediaUri(ref);
      if (cached && !cached.startsWith('data:')) { urls.set(path, cached); return cached; }
      const who = await auth?.();
      const response = await fetchImpl(`${base}/${encodeURIComponent(path)}`, { headers: headers(who?.token) });
      if (response.status === 404) return null;
      const url = urlFor(path, await json(response)); if (url) { urls.set(path, url); rememberMediaUrl(ref, url); }
      return url;
    },
  };
}
