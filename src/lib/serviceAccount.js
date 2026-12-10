import { createHash, createSign } from 'node:crypto';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/datastore';

/**
 * `Authorization` header provider for a Google service-account key (the JSON Firebase generates), cached until a
 * minute before expiry. Firestore requests made with it act as that account, so security rules do not apply.
 */
export function serviceAccountAuth(keyJson, { fetch: fetchImpl = (...a) => fetch(...a), now = Date.now } = {}) {
  let cached = null;
  return async () => {
    if (cached && cached.until > now()) return cached.header;
    const { client_email: iss, private_key: key } = JSON.parse(keyJson);
    const iat = Math.floor(now() / 1000), part = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 })}`;
    const assertion = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(key, 'base64url')}`;
    const response = await fetchImpl(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString() });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.access_token) throw Object.assign(new Error(`service_account_token: ${body.error || response.status}`), { code: 'service_account_token' });
    cached = { header: `Bearer ${body.access_token}`, until: now() + (Number(body.expires_in) - 60) * 1000 };
    return cached.header;
  };
}

export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');

/** Firestore options for host routes: the FIREBASE_SERVICE_ACCOUNT identity when set (which also keeps zenUsers in step
 *  with the blob; only it may write there), else the public-key path. */
export const hostFirestore = (keyJson = process.env.FIREBASE_SERVICE_ACCOUNT) => (keyJson ? { apiKey: '', authorization: serviceAccountAuth(keyJson), zenUsers: { hashToken } } : {});
