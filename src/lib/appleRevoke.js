import { createPrivateKey, sign } from 'node:crypto';

const APPLE = 'https://appleid.apple.com';
/** Native iOS sign-in codes are issued to the bundle id; the web Services ID is only used by the web popup. */
export const APPLE_CLIENT_IOS = 'com.greatta1998.zenmessage';
const form = (fields) => new URLSearchParams(fields).toString();
const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
const fail = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra });

/**
 * Sign in with Apple token revocation (App Store guideline 5.1.1(v)).
 * Authorization code from the device -> refresh token (/auth/token) -> /auth/revoke.
 * The ES256 client secret is signed with the .p8 from APPLE_SIWA_PRIVATE_KEY / APPLE_SIWA_KEY_ID / APPLE_TEAM_ID.
 */
export function createAppleRevoker({ env = process.env, fetch: fetchImpl = (...a) => fetch(...a), now = () => Date.now() } = {}) {
  const privateKey = String(env.APPLE_SIWA_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const keyId = String(env.APPLE_SIWA_KEY_ID || '').trim();
  const teamId = String(env.APPLE_TEAM_ID || '').trim();
  const configured = Boolean(privateKey && keyId && teamId);

  const clientSecret = (clientId) => {
    const iat = Math.floor(now() / 1000);
    const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const head = part({ alg: 'ES256', kid: keyId, typ: 'JWT' });
    const body = part({ iss: teamId, iat, exp: iat + 300, aud: APPLE, sub: clientId });
    const signature = sign('SHA256', Buffer.from(head + '.' + body), { key: createPrivateKey(privateKey), dsaEncoding: 'ieee-p1363' });
    return head + '.' + body + '.' + signature.toString('base64url');
  };

  async function post(path, fields) {
    const response = await fetchImpl(APPLE + path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form(fields),
    });
    const text = await response.text();
    let payload = {};
    try { payload = text ? JSON.parse(text) : {}; } catch { /* non-JSON error body */ }
    return { ok: response.ok, status: response.status, payload };
  }

  return {
    configured,
    clientSecret,
    /** Authorization code -> { subject, refreshToken }. Throws apple_invalid_grant (retry with a fresh code) or apple_exchange_failed. */
    async exchange(code, clientId = APPLE_CLIENT_IOS) {
      const { ok, payload } = await post('/auth/token', { client_id: clientId, client_secret: clientSecret(clientId), code, grant_type: 'authorization_code' });
      if (!ok || !payload.refresh_token) throw fail(payload.error === 'invalid_grant' ? 'apple_invalid_grant' : 'apple_exchange_failed', { apple: payload.error });
      let subject = '';
      try { subject = String(decode(String(payload.id_token).split('.')[1]).sub || ''); } catch { /* subject stays empty */ }
      return { subject, refreshToken: payload.refresh_token };
    },
    async revoke(refreshToken, clientId = APPLE_CLIENT_IOS) {
      const { ok, payload } = await post('/auth/revoke', { client_id: clientId, client_secret: clientSecret(clientId), token: refreshToken, token_type_hint: 'refresh_token' });
      if (!ok) throw fail('apple_revoke_failed', { apple: payload.error });
    },
  };
}
