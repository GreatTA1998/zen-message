import assert from 'node:assert/strict';
import test from 'node:test';
import { createAccounts, idpKeys } from './accounts.js';
import { nextAccountCode } from './accountCodes.js';

test('nextAccountCode mints at width 2, then auto-widens when a width is exhausted', () => {
  assert.equal(nextAccountCode('apple', 'a', () => false).length, 2);
  const taken2 = new Set();
  for (let i = 0; i < 100; i += 1) {
    const code = nextAccountCode('fill', `s-${i}`, (c) => taken2.has(c));
    assert.equal(code.length, 2, code);
    taken2.add(code);
  }
  assert.equal(taken2.size, 100);
  const wide = nextAccountCode('fill', 'overflow', (c) => taken2.has(c));
  assert.equal(wide.length, 3);
  assert.match(wide, /^\d{3}$/);
  assert.equal(nextAccountCode('x', 'y', () => true, { maxWidth: 2 }), null);
});

test('nextAccountCode is stable for the same identity when the preferred slot is free', () => {
  assert.equal(nextAccountCode('google', 'uid-1'), nextAccountCode('google', 'uid-1'));
  assert.notEqual(nextAccountCode('google', 'uid-1'), nextAccountCode('apple', 'uid-1'));
});

function fakeDb({ profiles = new Map(), idents = new Map(), codes = new Map() } = {}) {
  const store = {
    ...Object.fromEntries([...profiles].map(([k, v]) => [`zenProfiles/${k}`, v])),
    ...Object.fromEntries([...idents].map(([k, v]) => [`zenIdentities/${k}`, v])),
    ...Object.fromEntries([...codes].map(([k, v]) => [`zenCodes/${k}`, v])),
  };
  const writes = [];
  const collection = (name) => ({
    doc: (id) => {
      const path = `${name}/${id}`;
      return {
        id,
        path,
        async get() { return { exists: store[path] != null, data: () => store[path] }; },
        collection: () => ({ listDocuments: async () => [] }),
      };
    },
    where: () => ({
      get: async () => ({ docs: [], empty: true, size: 0 }),
      limit: () => ({ get: async () => ({ docs: [], empty: true, size: 0 }) }),
    }),
  });
  return {
    store,
    writes,
    doc: (path) => ({
      path,
      async get() { return { exists: store[path] != null, data: () => store[path] }; },
    }),
    collection,
    batch: () => ({ delete() { return this; }, commit: async () => {} }),
    async runTransaction(fn) {
      const tx = {
        async get(ref) { return ref.get(); },
        set(ref, data) {
          store[ref.path] = data;
          writes.push({ path: ref.path, data });
        },
      };
      return fn(tx);
    },
  };
}

test('mintToken creates an auto-widened account', async () => {
  const verify = async () => ({ provider: 'apple', subject: 'sub-1', email: 'a@b.co' });
  let claim;
  const auth = { createCustomToken: async (uid, claims) => { claim = claims?.zenBorn; return `tok:${uid}`; }, deleteUser: async () => {} };

  const profiles = new Map();
  for (let i = 0; i < 100; i += 1) profiles.set(String(i).padStart(2, '0'), { firstName: 'x' });
  const db = fakeDb({ profiles });
  const { customToken, uid } = await createAccounts({ db, auth, verify }).mintToken({ idToken: 'x', firstName: 'Ada' });
  assert.equal(uid.length, 3);
  assert.equal(customToken, `tok:${uid}`);
  assert.ok(db.writes.some((w) => w.path === `zenProfiles/${uid}` && w.data.firstName === 'Ada'));
  assert.ok(db.writes.some((w) => w.path === 'zenIdentities/apple:sub-1'));
  assert.ok(db.writes.some((w) => w.path === 'zenIdentities/email:a@b.co'));
  assert.equal(claim, db.store[`zenMeta/born_${uid}`]?.born);
});

test('mintToken reuses an existing identity mapping', async () => {
  const verify = async () => ({ provider: 'google', subject: 'g1', email: '' });
  const auth = { createCustomToken: async (uid) => `tok:${uid}` };
  const db = fakeDb({ idents: new Map([['google:g1', { uid: '07' }]]) });
  assert.deepEqual(await createAccounts({ db, auth, verify }).mintToken({ idToken: 'x' }), { customToken: 'tok:07', uid: '07' });
  assert.equal(db.writes.length, 0);
});

/** R23: migrated letter Auth UIDs (SZB/PPX/…) must mint for the same uid — not allocate a new numeric. */
test('mintToken reuses existing letter-uid identity (Apple returning user)', async () => {
  const verify = async () => ({ provider: 'apple', subject: 'apple-sub-szb', email: '' });
  const auth = { createCustomToken: async (uid) => `tok:${uid}` };
  const db = fakeDb({
    profiles: new Map([['SZB', { firstName: 'Dennis' }]]),
    idents: new Map([['apple:apple-sub-szb', { uid: 'SZB' }]]),
  });
  assert.deepEqual(
    await createAccounts({ db, auth, verify }).mintToken({ idToken: 'x' }),
    { customToken: 'tok:SZB', uid: 'SZB' },
  );
  assert.equal(db.writes.length, 0);
});

test('mintToken skips numeric slots reserved by zenCodes aliases', async () => {
  const verify = async () => ({ provider: 'apple', subject: 'alias-block', email: '' });
  const auth = { createCustomToken: async (uid) => `tok:${uid}` };
  const preferred = nextAccountCode('apple', 'alias-block');
  const db = fakeDb({ codes: new Map([[preferred, { uid: 'PPX' }]]) });
  const { uid } = await createAccounts({ db, auth, verify }).mintToken({ idToken: 'x' });
  assert.notEqual(uid, preferred);
});

/** R32: email hit must persist the new provider:subject so a later email-less sign-in still maps. */
test('mintToken backfills provider key when email already maps to a uid', async () => {
  const verify = async () => ({ provider: 'google', subject: 'g-new', email: 'shared@x.co' });
  const auth = { createCustomToken: async (uid) => `tok:${uid}` };
  const db = fakeDb({
    profiles: new Map([['SZB', { firstName: 'Dennis' }]]),
    idents: new Map([
      ['apple:a-old', { uid: 'SZB' }],
      ['email:shared@x.co', { uid: 'SZB' }],
    ]),
  });
  const { uid } = await createAccounts({ db, auth, verify }).mintToken({ idToken: 'x' });
  assert.equal(uid, 'SZB');
  assert.equal(db.store['zenIdentities/google:g-new']?.uid, 'SZB');
});

test('mintToken refuses when provider and email map to different uids', async () => {
  const verify = async () => ({ provider: 'google', subject: 'g-80', email: 'shared@x.co' });
  const auth = { createCustomToken: async (uid) => `tok:${uid}` };
  const db = fakeDb({
    idents: new Map([
      ['google:g-80', { uid: '80' }],
      ['email:shared@x.co', { uid: 'SZB' }],
    ]),
  });
  await assert.rejects(
    () => createAccounts({ db, auth, verify }).mintToken({ idToken: 'x' }),
    { code: 'identity_collision' },
  );
});

test('linkIdentity attaches a second provider; refuses foreign provider', async () => {
  const auth = { createCustomToken: async (uid) => `tok:${uid}` };
  const db = fakeDb({
    profiles: new Map([['80', { firstName: 'Dennis' }], ['SZB', { firstName: 'Other' }]]),
    idents: new Map([['apple:a1', { uid: '80' }]]),
  });
  assert.deepEqual(
    await createAccounts({
      db, auth, verify: async () => ({ provider: 'google', subject: 'g1', email: 'd@x.co' }),
    }).linkIdentity({ uid: '80', idToken: 'x' }),
    { ok: true, provider: 'google' },
  );
  assert.equal(db.store['zenIdentities/google:g1']?.uid, '80');
  assert.equal(db.store['zenIdentities/email:d@x.co']?.uid, '80');
  await assert.rejects(
    () => createAccounts({
      db, auth, verify: async () => ({ provider: 'google', subject: 'g1', email: '' }),
    }).linkIdentity({ uid: 'SZB', idToken: 'x' }),
    { code: 'provider_in_use' },
  );
  assert.deepEqual(idpKeys(['apple:a', 'email:x@y.z', 'google:g', 'retired_SZB']), ['apple:a', 'google:g']);
  await assert.rejects(
    () => createAccounts({ db: fakeDb(), auth, verify: async () => ({ provider: 'google', subject: 'g2', email: '' }) }).linkIdentity({ uid: '80', idToken: 'x' }),
    { code: 'sign_in_required' },
  );
  db.store['zenMeta/born_80'] = { born: 'n1' };
  const again = (subject, zenBorn) => createAccounts({ db, auth, verify: async () => ({ provider: 'google', subject, email: '' }) }).linkIdentity({ uid: '80', idToken: 'x', zenBorn });
  await assert.rejects(() => again('g-old'), { code: 'sign_in_required' });
  assert.equal(db.store['zenIdentities/google:g-old'], undefined);
  assert.deepEqual(await again('g1', 'n1'), { ok: true, provider: 'google' });
});
