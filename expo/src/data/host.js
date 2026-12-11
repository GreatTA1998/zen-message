/** Host base URL for kicks that rules can't express (auth token, notify route/settle, delete).
 * Use the Vercel app host — custom domain zen-message.com DNS can go NXDOMAIN (R18). */
export const PROD_API_HOST = 'https://zen-messenger.vercel.app';

export function apiHost(env = typeof process !== 'undefined' ? process.env : {}, locationHref) {
  const fromEnv = typeof env?.EXPO_PUBLIC_API_HOST === 'string' ? env.EXPO_PUBLIC_API_HOST.trim().replace(/\/$/, '') : '';
  if (fromEnv) return fromEnv;
  try {
    const href = locationHref ?? (typeof window !== 'undefined' ? window.location?.href : '');
    if (href && /^https?:/i.test(href)) {
      const u = new URL(href);
      if (u.protocol === 'https:' || u.hostname === 'localhost' || u.hostname === '127.0.0.1') return u.origin;
    }
  } catch { /* non-browser */ }
  return PROD_API_HOST;
}

/** POST JSON to the host with a Firebase ID token. Returns parsed JSON or throws `{ code, status }`. */
export async function hostPost(path, body, idToken, { fetchImpl = (...a) => fetch(...a), host = apiHost(), timeoutMs = 4000 } = {}) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ac && timeoutMs > 0 ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    let response;
    try {
      response = await fetchImpl(`${host}${path.startsWith('/') ? path : `/${path}`}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
        body: JSON.stringify(body ?? {}),
        signal: ac?.signal,
      });
    } catch (error) {
      const aborted = error?.name === 'AbortError' || error?.code === 20;
      throw Object.assign(new Error(aborted ? 'host_timeout' : 'host_unreachable'), {
        code: aborted ? 'host_timeout' : 'host_unreachable',
      });
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(payload.error || payload.code || `host_${response.status}`);
      err.code = payload.code || `host_${response.status}`;
      err.status = response.status;
      throw err;
    }
    return payload;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
