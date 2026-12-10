import { isAuthFailure } from './authFailure.js';
import { createCloudApi } from './cloudApi.js';
import { mediaAuth } from './mediaAuth.js';
import { createStorageMedia } from './mediaStorage.js';

const cloudApi = () => createCloudApi('live', { media: createStorageMedia({ auth: mediaAuth }) });
let cloud = null, authSignOut = null, chain = Promise.resolve();
export function setAuthSignOut(signOut) { authSignOut = typeof signOut === 'function' ? signOut : null; }
export { isAuthFailure };

/** One in-flight Firestore call per app: inbox polls write the live doc and must not race sends.
 *  Person lookup is read-only — never queue it behind those writes or ADD stays on "…". */
export async function api(path, options = {}) {
  const run = async () => {
    if (!cloud) cloud = cloudApi();
    try { return await cloud(path, options); }
    catch (error) { if (authSignOut && isAuthFailure(error)) authSignOut(); throw error; }
  };
  if ((options.method || 'GET') === 'GET' && path.startsWith('/v1/person')) return run();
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
