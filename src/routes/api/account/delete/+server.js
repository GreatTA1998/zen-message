import { adminAuth } from '$lib/admin.js';
import { createAccounts } from '$lib/accounts.js';

const json = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

/**
 * POST with Authorization: Bearer <Firebase ID token> → deletes the caller's account.
 * Apple accounts also send `{ appleCode }` (fresh authorization code) or `{ appleUnavailable: true }` (web) so Apple's tokens are revoked.
 */
export async function POST({ request }) {
  const header = request.headers.get('authorization') || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!idToken) return json({ code: 'sign_in_required' }, 401);
  try {
    const { uid } = await adminAuth().verifyIdToken(idToken);
    const body = await request.json().catch(() => ({}));
    await createAccounts().deleteAccount(uid, { appleCode: typeof body?.appleCode === 'string' ? body.appleCode : '', appleUnavailable: body?.appleUnavailable === true });
    return json({ ok: true }, 200);
  } catch (error) {
    if (error?.code === 'auth/id-token-expired' || error?.code === 'auth/argument-error' || error?.code === 'sign_in_required') {
      return json({ code: 'sign_in_required' }, 401);
    }
    if (error?.code === 'apple_reauth_required' || error?.code === 'apple_account_mismatch') return json({ code: error.code }, 409);
    console.error('[account/delete]', error?.code || error?.message || error);
    return json({ code: 'delete_failed' }, 500);
  }
}
