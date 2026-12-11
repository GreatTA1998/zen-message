import { createAccounts } from '$lib/accounts.js';
import { isLegacyId, isZenId } from '../../../../../expo/src/data/schema.js';

const json = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

/** Structured Vercel log — no tokens/subjects/emails. */
const logAuth = (status, code, extra = {}) => {
  console.log(JSON.stringify({ route: '/api/auth/token', status, code, ...extra }));
};

/** POST {idToken, firstName?} → {customToken, uid}. 400 sign_in_unverified · 503 not_migrated. */
export async function POST({ request }) {
  const t0 = Date.now();
  const rid = Math.random().toString(36).slice(2, 10);
  const done = (status, code, extra = {}) => logAuth(status, code, { ms: Date.now() - t0, requestId: rid, ...extra });
  let body;
  try { body = await request.json(); } catch {
    done(400, 'sign_in_unverified');
    return json({ code: 'sign_in_unverified' }, 400);
  }
  try {
    const result = await createAccounts().mintToken({ idToken: body?.idToken, firstName: body?.firstName || '' });
    const uid = String(result?.uid || '');
    done(200, 'ok', { uid, uidKind: isLegacyId(uid) ? 'letter' : isZenId(uid) ? 'numeric' : 'other' });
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
    if (error?.code === 'identity_collision' || error?.code === 'provider_in_use') {
      done(409, error.code);
      return json({ code: error.code }, 409);
    }
    console.error('[auth/token]', error?.code || error?.message || error);
    done(500, 'auth_token_failed');
    return json({ code: 'auth_token_failed' }, 500);
  }
}
