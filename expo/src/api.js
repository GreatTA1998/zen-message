import { createCloudApi } from './cloudApi.js';
import { mediaAuth } from './mediaAuth.js';
import { createStorageMedia } from './mediaStorage.js';

const cloudApi = () => createCloudApi('live', { media: createStorageMedia({ auth: mediaAuth }) });

/** Shipped builds always use in-process Firestore cloudApi (no HTTP twin / 8s abort). */
let cloud = null;

export async function api(path, options = {}) {
  if (!cloud) cloud = cloudApi();
  return cloud(path, options);
}

export function inboxPath() {
  return `/v1/inbox?offset=${new Date().getTimezoneOffset()}`;
}

const mediaCache = new Map();
/** Renderable URI for a message's media: inline data URIs as-is, `zen-media:` refs → Storage download URL (cached). */
export function mediaUri(ref) {
  if (typeof ref !== 'string' || !ref.startsWith('zen-media:')) return Promise.resolve(ref || null);
  if (!cloud) cloud = cloudApi();
  if (!mediaCache.has(ref)) {
    const pending = cloud.media(ref).then((uri) => { if (!uri) mediaCache.delete(ref); return uri; }, (error) => { mediaCache.delete(ref); throw error; });
    mediaCache.set(ref, pending);
  }
  return mediaCache.get(ref);
}
