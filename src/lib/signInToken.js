import { createPublicKey, verify } from 'node:crypto';

const PROJECT = 'project-z-e00fd';
const APPLE = { iss: 'https://appleid.apple.com', aud: 'com.greatta1998.zenmessage', jwks: 'https://appleid.apple.com/auth/keys' };
const FIREBASE = { iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, jwks: 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com' };
const unverified = () => Object.assign(new Error('sign_in_unverified'), { code: 'sign_in_unverified', expected: true });
const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/**
 * Sign-in identity for `/v1/session`, taken only from a verified token, never from the request body. An Apple identity
 * token (native iOS) or a Firebase ID token (Google on iOS, Google/Apple on web) maps to the same `{provider, subject}`
 * the app derives in expo/src/firebaseAuth.js, so existing accounts match. Email counts only when the issuer verified it.
 */
export function createTokenVerifier({ fetch: fetchImpl = (...a) => fetch(...a), now = () => Date.now() } = {}) {
  const jwks = new Map();
  async function keyFor(url, kid) {
    let cached = jwks.get(url);
    if (!cached || (!cached.keys.has(kid) && now() - cached.at > 60_000)) {
      const { keys = [] } = await (await fetchImpl(url)).json();
      cached = { at: now(), keys: new Map(keys.map((jwk) => [jwk.kid, createPublicKey({ key: jwk, format: 'jwk' })])) };
      jwks.set(url, cached);
    }
    return cached.keys.get(kid);
  }
  return async function verifyIdentity(idToken) {
    const [head, body, signature] = typeof idToken === 'string' ? idToken.split('.') : [];
    let header, claims;
    try { header = decode(head); claims = decode(body); } catch { throw unverified(); }
    const issuer = [APPLE, FIREBASE].find((i) => i.iss === claims.iss), t = now() / 1000;
    if (!issuer || header.alg !== 'RS256' || claims.aud !== issuer.aud || !(claims.exp > t) || !(claims.iat < t + 300) || !claims.sub) throw unverified();
    const key = await keyFor(issuer.jwks, header.kid);
    if (!key || !signature || !verify('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))) throw unverified();
    const email = claims.email_verified === true || claims.email_verified === 'true' ? String(claims.email || '').trim().toLowerCase() : '';
    if (issuer === APPLE) return { provider: 'apple', subject: claims.sub, email };
    const identities = claims.firebase?.identities || {};
    if (identities['apple.com']?.[0]) return { provider: 'apple', subject: identities['apple.com'][0], email };
    if (identities['google.com']?.[0]) return { provider: 'google', subject: claims.sub, email };
    throw unverified();
  };
}
