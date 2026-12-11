import { adminAuth } from '$lib/admin.js';
import { createAccounts } from '$lib/accounts.js';
import { apiLog, requestId } from '$lib/apiLog.js';

const json = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

const ROUTE = '/api/account/delete';

/** POST with Authorization: Bearer <Firebase ID token> → deletes the caller's account. */
export async function POST({ request }) {
  const rid = requestId();
  const t0 = Date.now();
  const done = (status, code, uid) => apiLog({ route: ROUTE, status, code, ms: Date.now() - t0, requestId: rid, uid });
  const header = request.headers.get('authorization') || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!idToken) {
    done(401, 'sign_in_required');
    return json({ code: 'sign_in_required' }, 401);
  }
  try {
    const { uid } = await adminAuth().verifyIdToken(idToken);
    await createAccounts().deleteAccount(uid);
    done(200, 'ok', uid);
    return json({ ok: true }, 200);
  } catch (error) {
    if (error?.code === 'auth/id-token-expired' || error?.code === 'auth/argument-error' || error?.code === 'sign_in_required') {
      done(401, 'sign_in_required');
      return json({ code: 'sign_in_required' }, 401);
    }
    console.error('[account/delete]', error?.code || error?.message || error);
    done(500, 'delete_failed');
    return json({ code: 'delete_failed' }, 500);
  }
}
