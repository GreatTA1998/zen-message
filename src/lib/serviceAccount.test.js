import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { createFirestoreStorage } from '../../expo/src/cloudApi.js';
import { hostFirestore, serviceAccountAuth } from './serviceAccount.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keyJson = JSON.stringify({ type: 'service_account', client_email: 'host@project-z-e00fd.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString());

function fakeGoogle({ status = 200 } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (url === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(init.body), [header, claims, signature] = form.get('assertion').split('.');
      assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      assert.ok(createVerify('RSA-SHA256').update(`${header}.${claims}`).verify(publicKey, signature, 'base64url'));
      return new Response(JSON.stringify(status === 200 ? { access_token: `at${calls.length}`, expires_in: 3600 } : { error: 'invalid_grant' }), { status });
    }
    return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 });
  };
  return { fetch, calls };
}

test('signs a JWT for the account and caches the token until a minute before expiry', async () => {
  let t = Date.UTC(2026, 11, 10);
  const google = fakeGoogle(), auth = serviceAccountAuth(keyJson, { fetch: google.fetch, now: () => t });
  assert.equal(await auth(), 'Bearer at1');
  const claims = decode(new URLSearchParams(google.calls[0].init.body).get('assertion').split('.')[1]);
  assert.deepEqual({ ...claims, iat: 0, exp: claims.exp - claims.iat }, { iss: 'host@project-z-e00fd.iam.gserviceaccount.com', scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: 0, exp: 3600 });
  t += 3500 * 1000;
  assert.equal(await auth(), 'Bearer at1');
  t += 100 * 1000;
  assert.equal(await auth(), 'Bearer at2');
  assert.equal(google.calls.length, 2);
});

test('a rejected key fails loudly instead of falling back to the public key', async () => {
  await assert.rejects(serviceAccountAuth(keyJson, { fetch: fakeGoogle({ status: 400 }).fetch })(), { code: 'service_account_token', message: /invalid_grant/ });
});

test('host Firestore requests carry the account token and no API key; unset env keeps the public-key path', async () => {
  const google = fakeGoogle();
  const storage = createFirestoreStorage('live', { fetch: google.fetch, apiKey: '', authorization: serviceAccountAuth(keyJson, { fetch: google.fetch }) });
  await storage.transact((store) => store.getItem('zen-message.device'));
  const read = google.calls.find((c) => c.url.includes('/zenExpoState/live'));
  assert.equal(read.init.headers.Authorization, 'Bearer at1');
  assert.ok(!read.url.includes('key='));
  assert.deepEqual(hostFirestore(''), {});
  assert.deepEqual(Object.keys(hostFirestore(keyJson)), ['apiKey', 'authorization', 'zenUsers']);
});
