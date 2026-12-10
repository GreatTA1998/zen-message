import { isAuthFailure } from './authFailure.js';
import { createCloudApi } from './cloudApi.js';
import { messagePhoto } from './delivery.js';
import { isMediaRef, mediaIdFor } from './mediaRef.js';
import { mediaAuth } from './mediaAuth.js';
import { createStorageMedia } from './mediaStorage.js';
import { STORAGE_PUT_TIMEOUT_MS, withTimeout } from './timeout.js';

const cloudApi = () => createCloudApi('live', { media: createStorageMedia({ auth: mediaAuth }) });
let cloud = null, authSignOut = null, chain = Promise.resolve();
const media = createStorageMedia({ auth: mediaAuth });
export function setAuthSignOut(signOut) { authSignOut = typeof signOut === 'function' ? signOut : null; }
export { isAuthFailure };

/** Prod host for sends (native has no same-origin). Web uses the page origin when https. */
export function messagesHost() {
  const origin = typeof location !== 'undefined' && location?.origin && /^https:\/\//.test(location.origin) ? location.origin : '';
  return origin || 'https://zen-message.com';
}

const isMessagesPost = (path, method) => method === 'POST' && new URL(path, 'http://device.local').pathname === '/v1/messages';
/** Host route not on production yet (pre-merge) or unreachable — fall back to on-device cloudApi. */
export const hostUnavailable = (error) => Boolean(error && (
  error.status === 404
  || error.code === 'host_unreachable'
  || error.name === 'TypeError'
  || error.name === 'AbortError'
));

/** Short probe so a missing/hung host does not consume the outbox's full send budget before local fallback. */
export const HOST_SEND_MS = 8_000;

/** Offload drawing/photo on the device before the host write (server has no Firebase user). */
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

async function hostSend(body, options) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const work = (async () => {
    const response = await fetch(`${messagesHost()}/api/v1/messages`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}) },
      body: JSON.stringify(body || {}),
      signal: ac?.signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error || 'request_failed');
      error.code = payload.error || 'request_failed';
      error.status = response.status;
      throw error;
    }
    return payload;
  })();
  const hostTimedOut = () => { const e = new Error('host_unreachable'); e.code = 'host_unreachable'; return e; };
  try { return await withTimeout(work, HOST_SEND_MS, hostTimedOut()); }
  catch (error) { ac?.abort(); throw error; }
}

async function localSend(path, options, body) {
  if (!cloud) cloud = cloudApi();
  return cloud(path, { ...options, body });
}

/** Prefer hosted send (no phone OCC on live); if host is missing/unreachable, same-device cloudApi still works. Quiet inbox stays read-only either way. */
export async function api(path, options = {}) {
  const method = options.method || 'GET';
  const run = async () => {
    try {
      if (isMessagesPost(path, method)) {
        const body = await prepareMessageBody(options.body);
        try { return await hostSend(body, options); }
        catch (error) {
          if (!hostUnavailable(error)) throw error;
          return await localSend(path, options, body);
        }
      }
      if (!cloud) cloud = cloudApi();
      return await cloud(path, options);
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
  if (!cloud) cloud = cloudApi();
  if (!mediaCache.has(ref)) {
    const pending = cloud.media(ref).then((uri) => { if (!uri) mediaCache.delete(ref); return uri; }, (error) => { mediaCache.delete(ref); throw error; });
    mediaCache.set(ref, pending);
  }
  return mediaCache.get(ref);
}
