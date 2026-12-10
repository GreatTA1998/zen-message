import { adminAuth } from '$lib/admin.js';
import { createAccounts } from '$lib/accounts.js';

const json = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

/** POST with Authorization: Bearer <Firebase ID token> → deletes the caller's account. */
export async function POST({ request }) {
  const header = request.headers.get('authorization') || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!idToken) return json({ code: 'sign_in_required' }, 401);
  try {
    const { uid } = await adminAuth().verifyIdToken(idToken);
    await createAccounts().deleteAccount(uid);
    return json({ ok: true }, 200);
  } catch (error) {
    if (error?.code === 'auth/id-token-expired' || error?.code === 'auth/argument-error' || error?.code === 'sign_in_required') {
      return json({ code: 'sign_in_required' }, 401);
    }
    console.error('[account/delete]', error?.code || error?.message || error);
    return json({ code: 'delete_failed' }, 500);
  }
}
