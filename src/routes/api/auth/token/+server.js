import { createAccounts } from '$lib/accounts.js';
import { apiLog, requestId } from '$lib/apiLog.js';
import { isLegacyId, isZenId } from '../../../../../expo/src/data/schema.js';

const json = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

const ROUTE = '/api/auth/token';

/** POST {idToken, firstName?} → {customToken, uid}. 400 sign_in_unverified · 503 not_migrated. */
export async function POST({ request }) {
  const rid = requestId();
  const t0 = Date.now();
  const done = (status, code, extra = {}) => {
    apiLog({ route: ROUTE, status, code, ms: Date.now() - t0, requestId: rid, ...extra });
  };
  let body;
  try { body = await request.json(); } catch {
    done(400, 'sign_in_unverified');
    return json({ code: 'sign_in_unverified' }, 400);
  }
  try {
    const result = await createAccounts().mintToken({ idToken: body?.idToken, firstName: body?.firstName || '' });
    const uid = String(result?.uid || '');
    done(200, 'ok', {
      uid,
      uidKind: isLegacyId(uid) ? 'letter' : isZenId(uid) ? 'numeric' : 'other',
    });
    return json(result, 200);
  } catch (error) {
    if (error?.code === 'sign_in_unverified') {
      done(400, 'sign_in_unverified');
      return json({ code: 'sign_in_unverified' }, 400);
    }
    if (error?.code === 'not_migrated') {
      done(503, 'not_migrated');
      return json({ code: 'not_migrated' }, 503);
    }
    if (error?.code === 'code_exhausted') {
      done(503, 'code_exhausted');
      return json({ code: 'code_exhausted' }, 503);
    }
    console.error('[auth/token]', error?.code || error?.message || error);
    done(500, 'auth_token_failed');
    return json({ code: 'auth_token_failed' }, 500);
  }
}
