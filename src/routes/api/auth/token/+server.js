import { createAccounts } from '$lib/accounts.js';
import { isLegacyId, isZenId } from '../../../../../expo/src/data/schema.js';

const json = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

/** Structured so Vercel runtime logs show /api/auth/token even on 400 (no PII subjects/emails). */
const logAuth = (status, code, extra = {}) => {
  console.log(JSON.stringify({ route: '/api/auth/token', status, code, ...extra }));
};

/** POST {idToken, firstName?} → {customToken, uid}. 400 sign_in_unverified · 503 not_migrated. */
export async function POST({ request }) {
  let body;
  try { body = await request.json(); } catch {
    logAuth(400, 'sign_in_unverified', { reason: 'bad_json' });
    return json({ code: 'sign_in_unverified' }, 400);
  }
  try {
    const result = await createAccounts().mintToken({ idToken: body?.idToken, firstName: body?.firstName || '' });
    const uid = String(result?.uid || '');
    logAuth(200, 'ok', {
      uidKind: isLegacyId(uid) ? 'letter' : isZenId(uid) ? 'numeric' : 'other',
      uid,
    });
    return json(result, 200);
  } catch (error) {
    if (error?.code === 'sign_in_unverified') {
      logAuth(400, 'sign_in_unverified');
      return json({ code: 'sign_in_unverified' }, 400);
    }
    if (error?.code === 'not_migrated') {
      logAuth(503, 'not_migrated');
      return json({ code: 'not_migrated' }, 503);
    }
    if (error?.code === 'code_exhausted') {
      logAuth(503, 'code_exhausted');
      return json({ code: 'code_exhausted' }, 503);
    }
    console.error('[auth/token]', error?.code || error?.message || error);
    logAuth(500, 'auth_token_failed');
    return json({ code: 'auth_token_failed' }, 500);
  }
}
