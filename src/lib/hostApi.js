import { createCloudApi } from '../../expo/src/cloudApi.js';
import { EXPO_PUSH_URL } from '../../expo/src/expoPush.js';
import { hostFirestore } from './serviceAccount.js';

/**
 * The app's whole API on Vercel: `/api/v1/*` runs deviceApi's `/v1/*` over the shared doc as the host's service
 * account, so phones never touch Firestore. Only `POST /v1/session` works without a session token (hex(24)); other
 * requests without one are rejected before any Firestore read. No isolate-wide mutex: writes resolve by OCC retries.
 * The app signs out on 401/403, so only `sign_in_required` maps to 401.
 */
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
export const isSessionToken = (token) => typeof token === 'string' && /^[a-f0-9]{48}$/i.test(token);

let cloud = null;
const run = (path, options) => (cloud ??= createCloudApi('live', { pushEndpoint: EXPO_PUSH_URL, ...hostFirestore() }))(path, options);

export async function handleApi(request, path, { call = run } = {}) {
  const method = request.method, header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const body = method === 'POST' ? await request.json().catch(() => null) : undefined;
  const signIn = method === 'POST' && new URL(path, 'http://host.local').pathname === '/v1/session';
  if (!signIn && !isSessionToken(token)) return json({ error: 'sign_in_required' }, 401);
  try {
    return json(await call(path, { token: token || undefined, method, body: body ?? undefined }), 200);
  } catch (error) {
    const code = String(error?.code || error?.message || 'request_failed');
    if (!error?.expected) console.error('[api]', method, path.split('?')[0], error);
    return json({ error: code }, code === 'sign_in_required' ? 401 : error?.expected ? 400 : 500);
  }
}
