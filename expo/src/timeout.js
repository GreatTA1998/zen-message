/** Shared send/Storage timing. */
export const STORAGE_PUT_TIMEOUT_MS = 8000;
export const SEND_TIMEOUT_MS = 45_000;


export function withTimeout(promise, ms, error) {
  if (!Number.isFinite(ms) || ms <= 0) return promise;
  let timer;
  const pending = Promise.resolve(promise);
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(error), ms); });
  return Promise.race([pending, timeout]).finally(() => { clearTimeout(timer); pending.catch(() => {}); });
}
