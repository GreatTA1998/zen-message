import { isAuthFailure } from './authFailure.js';
import { mediaAuth } from './mediaAuth.js';
import { createStorageMedia, offloadMedia } from './mediaStorage.js';
import { HOST_TIMEOUT_MS, withTimeout } from './timeout.js';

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
      return await hostRequest(path, post ? { ...options, body: await offloadMedia(options.body, media.put) } : options);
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
