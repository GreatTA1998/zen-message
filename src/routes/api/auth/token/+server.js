import { createAccounts } from '$lib/accounts.js';

const json = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

/** POST {idToken, firstName?} → {customToken, uid}. 400 sign_in_unverified · 503 not_migrated. */
export async function POST({ request }) {
  let body;
  try { body = await request.json(); } catch { return json({ code: 'sign_in_unverified' }, 400); }
  try {
    const result = await createAccounts().mintToken({ idToken: body?.idToken, firstName: body?.firstName || '' });
    return json(result, 200);
  } catch (error) {
    if (error?.code === 'sign_in_unverified') return json({ code: 'sign_in_unverified' }, 400);
    if (error?.code === 'not_migrated') return json({ code: 'not_migrated' }, 503);
    if (error?.code === 'code_exhausted') return json({ code: 'code_exhausted' }, 503);
    console.error('[auth/token]', error?.code || error?.message || error);
    return json({ code: 'auth_token_failed' }, 500);
  }
}
