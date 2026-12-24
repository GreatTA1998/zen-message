import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { createTokenVerifier } from './signInToken.js';

const NOW = 1_800_000_000_000, t = NOW / 1000;
const pair = (kid) => { const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }); return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' } }; };
const apple = pair('apple-1'), google = pair('google-1'), stranger = pair('apple-1');
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function jwt(claims, key, header = { alg: 'RS256', kid: key.kid }) {
  const data = `${b64(header)}.${b64(claims)}`;
  return `${data}.${sign('RSA-SHA256', Buffer.from(data), key.privateKey).toString('base64url')}`;
}
const appleClaims = (extra = {}) => ({ iss: 'https://appleid.apple.com', aud: 'com.greatta1998.zenmessage', sub: '001234.abcd.0001', iat: t - 10, exp: t + 600, email: 'Ada@Example.com', email_verified: 'true', ...extra });
const firebaseClaims = (identities, extra = {}) => ({ iss: 'https://securetoken.google.com/project-z-e00fd', aud: 'project-z-e00fd', sub: 'fbUid123', iat: t - 10, exp: t + 3600, email: 'gus@example.com', email_verified: true, firebase: { identities, sign_in_provider: 'google.com' }, ...extra });
function verifier() {
  const fetches = [];
  const fetch = async (url) => { fetches.push(url); return { json: async () => ({ keys: [url.includes('apple') ? apple.jwk : google.jwk] }) }; };
  return { verify: createTokenVerifier({ fetch, now: () => NOW }), fetches };
}

test('an Apple identity token maps to apple:<sub>, with the email only when Apple verified it', async () => {
  const { verify, fetches } = verifier();
  assert.deepEqual(await verify(jwt(appleClaims(), apple)), { provider: 'apple', subject: '001234.abcd.0001', email: 'ada@example.com' });
  assert.deepEqual(await verify(jwt(appleClaims({ email_verified: 'false' }), apple)), { provider: 'apple', subject: '001234.abcd.0001', email: '' });
  assert.equal(fetches.length, 1);
});

test('a Firebase ID token maps like the app does: Apple-linked users by Apple sub, Google users by Firebase uid', async () => {
  const { verify } = verifier();
  assert.deepEqual(await verify(jwt(firebaseClaims({ 'google.com': ['10987'] }), google)), { provider: 'google', subject: 'fbUid123', email: 'gus@example.com' });
  assert.deepEqual(await verify(jwt(firebaseClaims({ 'apple.com': ['001234.abcd.0001'], 'google.com': ['10987'] }), google)), { provider: 'apple', subject: '001234.abcd.0001', email: 'gus@example.com' });
});

test('forged, expired, foreign or anonymous tokens are rejected', async () => {
  const { verify } = verifier();
  const rejected = [
    undefined, '', 'not.a.jwt', jwt(appleClaims(), stranger), jwt(appleClaims({ aud: 'host.exp.Exponent' }), apple),
    jwt(appleClaims({ exp: t - 1 }), apple), jwt(appleClaims({ iss: 'https://evil.example' }), apple), jwt(appleClaims({ sub: '' }), apple),
    jwt(appleClaims(), apple, { alg: 'none', kid: 'apple-1' }), jwt(firebaseClaims({}, { firebase: { identities: {}, sign_in_provider: 'anonymous' } }), google),
    jwt(firebaseClaims({ 'google.com': ['1'] }), apple, { alg: 'RS256', kid: 'google-1' }),
  ];
  for (const token of rejected) await assert.rejects(verify(token), { code: 'sign_in_unverified', expected: true }, String(token).slice(0, 40));
});
