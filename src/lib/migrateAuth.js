import { adminAuth } from './admin.js';
import { isUid, normalizeId } from '../../expo/src/data/schema.js';

const json = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

const UNVERIFIED_CODES = new Set([
  'auth/id-token-revoked',
  'auth/id-token-expired',
  'auth/invalid-id-token',
  'auth/argument-error',
  'auth/user-not-found',
]);

/**
 * POST { idToken } → { customToken, uid }.
 * Used once on native 1.0.3 boot to move an existing JS AsyncStorage session (custom-token ID token,
 * whose `claims.firebase.identities` is empty so signInToken.js cannot verify it) into native Keychain.
 */
export async function handleMigrate(request, { auth } = {}) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ code: 'sign_in_unverified' }, 400);
  }
  const idToken = typeof body?.idToken === 'string' ? body.idToken.trim() : '';
  if (!idToken) return json({ code: 'sign_in_unverified' }, 400);

  let decoded;
  let admin;
  try {
    admin = auth || adminAuth();
    decoded = await admin.verifyIdToken(idToken, true);
  } catch (error) {
    const code = error?.code;
    if (UNVERIFIED_CODES.has(code)) return json({ code: 'sign_in_unverified' }, 401);
    if (code === 'auth/user-disabled') return json({ code: 'user_disabled' }, 403);
    console.error('[auth/migrate] verify', code || error?.message || error);
    return json({ code: 'migrate_failed' }, 500);
  }

  const uid = typeof decoded?.uid === 'string' ? decoded.uid : '';
  if (!uid || !isUid(uid) || uid !== normalizeId(uid)) {
    return json({ code: 'sign_in_unverified' }, 403);
  }

  try {
    const customToken = await admin.createCustomToken(uid);
    return json({ customToken, uid }, 200);
  } catch (error) {
    console.error('[auth/migrate] mint', error?.code || error?.message || error);
    return json({ code: 'migrate_failed' }, 500);
  }
}
