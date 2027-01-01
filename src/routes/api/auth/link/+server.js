import { adminAuth } from '$lib/admin.js';
import { createAccounts } from '$lib/accounts.js';

const json = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

/** POST Bearer + `{ idToken }` → attach that IdP to the current Zen uid. */
export async function POST({ request }) {
  const header = request.headers.get('authorization') || '';
  const sessionToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!sessionToken) return json({ code: 'sign_in_required' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ code: 'sign_in_unverified' }, 400); }
  try {
    const { uid, zenBorn } = await adminAuth().verifyIdToken(sessionToken, true);
    return json(await createAccounts().linkIdentity({ uid, idToken: body?.idToken, zenBorn }), 200);
  } catch (error) {
    const code = error?.code;
    if (code === 'auth/id-token-expired' || code === 'auth/id-token-revoked' || code === 'auth/user-not-found' || code === 'auth/argument-error' || code === 'sign_in_required') {
      return json({ code: 'sign_in_required' }, 401);
    }
    if (code === 'sign_in_unverified') return json({ code }, 400);
    if (code === 'provider_in_use' || code === 'identity_collision') return json({ code }, 409);
    console.error('[auth/link]', code || error?.message || error);
    return json({ code: 'link_failed' }, 500);
  }
}
