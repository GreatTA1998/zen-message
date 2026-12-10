import { createCloudApi } from '../../expo/src/cloudApi.js';
import { EXPO_PUSH_URL } from '../../expo/src/expoPush.js';
import { hostFirestore } from './serviceAccount.js';
import { createTokenVerifier } from './signInToken.js';

/**
 * The app's whole API on Vercel: `/api/v1/*` runs deviceApi's `/v1/*` over the shared doc as the host's service
 * account, so phones never touch Firestore. Only `POST /v1/session` works without a session token (hex(24)), and its
 * identity comes from the verified `idToken` (signInToken.js), never the body; other requests without a session token
 * are rejected before any Firestore read. No isolate-wide mutex: writes resolve by OCC retries.
 * The app signs out on 401/403, so only `sign_in_required` maps to 401.
 */
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
export const isSessionToken = (token) => typeof token === 'string' && /^[a-f0-9]{48}$/i.test(token);

let cloud = null, verifier = null;
const cloudApi = () => (cloud ??= createCloudApi('live', { pushEndpoint: EXPO_PUSH_URL, ...hostFirestore() }));
const run = (path, options) => cloudApi()(path, options);
/** Lookup without the blob; any doubt or failure (null/throw) falls back to deviceApi over the blob. */
const zenUsersPerson = (token, code) => cloudApi().person?.(token, code) ?? null;
const verifyIdentity = (idToken) => (verifier ??= createTokenVerifier())(idToken);

export async function handleApi(request, path, { call = run, verify = verifyIdentity, person = zenUsersPerson } = {}) {
  const method = request.method, header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const body = method === 'POST' ? await request.json().catch(() => null) : undefined;
  const url = new URL(path, 'http://host.local'), signIn = method === 'POST' && url.pathname === '/v1/session';
  if (!signIn && !isSessionToken(token)) return json({ error: 'sign_in_required' }, 401);
  try {
    if (method === 'GET' && url.pathname === '/v1/person') {
      const hit = await Promise.resolve().then(() => person(token, url.searchParams.get('code'))).catch((error) => { console.warn('[api] person fast path', error?.code || error); return null; });
      if (hit) return json(hit, 200);
    }
    const input = signIn ? { ...body, ...(await verify(body?.idToken)) } : body;
    return json(await call(path, { token: token || undefined, method, body: input ?? undefined }), 200);
  } catch (error) {
    const code = String(error?.code || error?.message || 'request_failed');
    if (!error?.expected) console.error('[api]', method, path.split('?')[0], error);
    return json({ error: code }, code === 'sign_in_required' ? 401 : error?.expected ? 400 : 500);
  }
}
