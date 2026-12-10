/**
 * Shared send/Storage timing and Firestore size limits.
 *
 * A Commit whose `json` stringValue is over 1,048,487 bytes (un-indexed field cap, 1 MiB − 89)
 * is rejected by Firestore as INVALID_ARGUMENT ("The value of property … is longer than 1048487 bytes"
 * or "A document cannot be written because it exceeds the maximum size allowed.").
 */
export const FIRESTORE_STRING_LIMIT = 1048487;
export const STORAGE_PUT_TIMEOUT_MS = 8000;
/** Live `zenExpoState` is ~0.75MB; CFNetwork + conflict retries need headroom past a quiet ~1–6s commit. */
export const FIRESTORE_TIMEOUT_MS = 15_000;
/** Storage put (8s) + a few full-doc commit attempts under inbox-poll conflicts. */
export const SEND_TIMEOUT_MS = 45_000;
/** One app → host request: the host's own Firestore read, commit retries and pushes. Leaves send budget for a put. */
export const HOST_TIMEOUT_MS = 30_000;

export const utf8Bytes = (s) => (typeof Buffer !== 'undefined' ? Buffer.byteLength(s) : new TextEncoder().encode(s).length);

export function withTimeout(promise, ms, error) {
  if (!Number.isFinite(ms) || ms <= 0) return promise;
  let timer;
  const pending = Promise.resolve(promise);
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(error), ms); });
  return Promise.race([pending, timeout]).finally(() => { clearTimeout(timer); pending.catch(() => {}); });
}
