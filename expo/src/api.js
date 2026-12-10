import { isAuthFailure } from './authFailure.js';
import { messagePhoto } from './delivery.js';
import { isMediaRef, mediaIdFor } from './mediaRef.js';
import { mediaAuth } from './mediaAuth.js';
import { createStorageMedia } from './mediaStorage.js';
import { HOST_TIMEOUT_MS, STORAGE_PUT_TIMEOUT_MS, withTimeout } from './timeout.js';

let authSignOut = null, chain = Promise.resolve();
const media = createStorageMedia({ auth: mediaAuth });
export function setAuthSignOut(signOut) { authSignOut = typeof signOut === 'function' ? signOut : null; }
export { isAuthFailure };

/** The API host (src/routes/api/v1): a build-time override (simulator runs against a preview), the page origin on
 *  https web, else production (native has no origin). */
export function apiHost() {
  const origin = typeof location !== 'undefined' && location?.origin && /^https:\/\//.test(location.origin) ? location.origin : '';
  return process.env.EXPO_PUBLIC_API_HOST || origin || 'https://zen-message.com';
}

/** Offload drawing/photo to Storage on the device before the host write (the host has no Firebase user). */
async function prepareMessageBody(body) {
  if (!body || typeof body !== 'object') return body;
  let next = body, fallback = null;
  const putTimedOut = () => { const e = new Error('storage_timeout'); e.code = 'storage_408'; e.status = 408; return e; };
  for (const kind of ['sticker', 'photo']) {
    if (kind === 'photo' && body.sticker) continue;
    const data = typeof body[kind] === 'string' && !isMediaRef(body[kind]) ? messagePhoto(body[kind]) : null;
    if (!data) continue;
    fallback ??= `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    try {
      const ref = await withTimeout(media.put(mediaIdFor(body.clientId, kind, fallback), data), STORAGE_PUT_TIMEOUT_MS, putTimedOut());
      if (isMediaRef(ref)) next = { ...next, [kind]: ref };
    } catch { /* inline fallback; host save() rejects if over Firestore cap */ }
  }
  return next;
}

async function hostRequest(path, { token, method = 'GET', body }) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const work = (async () => {
    const response = await fetch(`${apiHost()}/api${path}`, {
      method,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
      signal: ac?.signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(payload.error || 'request_failed'), { code: payload.error || 'request_failed', status: response.status });
    return payload;
  })();
  try { return await withTimeout(work, HOST_TIMEOUT_MS, Object.assign(new Error('host_timeout'), { code: 'host_timeout' })); }
  catch (error) { ac?.abort(); throw error; }
}

/** One request at a time per app, so a send and the 4 s inbox poll arrive in order. */
export async function api(path, options = {}) {
  const run = async () => {
    try {
      const post = options.method === 'POST' && new URL(path, 'http://device.local').pathname === '/v1/messages';
      return await hostRequest(path, post ? { ...options, body: await prepareMessageBody(options.body) } : options);
    } catch (error) { if (authSignOut && isAuthFailure(error)) authSignOut(); throw error; }
  };
  const next = chain.then(run, run);
  chain = next.catch(() => {});
  return next;
}

export function inboxPath() {
  return `/v1/inbox?offset=${new Date().getTimezoneOffset()}`;
}

const mediaCache = new Map();
export function mediaUri(ref) {
  if (typeof ref !== 'string' || !ref.startsWith('zen-media:')) return Promise.resolve(ref || null);
  if (!mediaCache.has(ref)) {
    const pending = media.url(ref).then((uri) => { if (!uri) mediaCache.delete(ref); return uri; }, (error) => { mediaCache.delete(ref); throw error; });
    mediaCache.set(ref, pending);
  }
  return mediaCache.get(ref);
}
