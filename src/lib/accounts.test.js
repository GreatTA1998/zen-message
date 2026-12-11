import assert from 'node:assert/strict';
import test from 'node:test';
import { createAccounts, idpKeys, nextAccountCode } from './accounts.js';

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

function fakeDb({ cutover = true, profiles = new Map(), idents = new Map(), codes = new Map() } = {}) {
  const store = {
    'zenMeta/cutover': cutover ? { at: 1 } : null,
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

test('mintToken refuses before cutover and creates an auto-widened account after', async () => {
  const verify = async () => ({ provider: 'apple', subject: 'sub-1', email: 'a@b.co' });
  const auth = { createCustomToken: async (uid) => `tok:${uid}`, deleteUser: async () => {} };

  await assert.rejects(
    () => createAccounts({ db: fakeDb({ cutover: false }), auth, verify }).mintToken({ idToken: 'x' }),
    { code: 'not_migrated' },
  );

  const profiles = new Map();
  for (let i = 0; i < 100; i += 1) profiles.set(String(i).padStart(2, '0'), { firstName: 'x' });
  const db = fakeDb({ cutover: true, profiles });
  const { customToken, uid } = await createAccounts({ db, auth, verify }).mintToken({ idToken: 'x', firstName: 'Ada' });
  assert.equal(uid.length, 3);
  assert.equal(customToken, `tok:${uid}`);
  assert.ok(db.writes.some((w) => w.path === `zenProfiles/${uid}` && w.data.firstName === 'Ada'));
  assert.ok(db.writes.some((w) => w.path === 'zenIdentities/apple:sub-1'));
  assert.ok(db.writes.some((w) => w.path === 'zenIdentities/email:a@b.co'));
});

test('mintToken reuses an existing identity mapping', async () => {
  const verify = async () => ({ provider: 'google', subject: 'g1', email: '' });
  const auth = { createCustomToken: async (uid) => `tok:${uid}` };
  const db = fakeDb({ cutover: true, idents: new Map([['google:g1', { uid: '07' }]]) });
  assert.deepEqual(await createAccounts({ db, auth, verify }).mintToken({ idToken: 'x' }), { customToken: 'tok:07', uid: '07' });
  assert.equal(db.writes.length, 0);
});

/** R23: migrated letter Auth UIDs (SZB/PPX/…) must mint for the same uid — not allocate a new numeric. */
test('mintToken reuses existing letter-uid identity (Apple returning user)', async () => {
  const verify = async () => ({ provider: 'apple', subject: 'apple-sub-szb', email: '' });
  const auth = { createCustomToken: async (uid) => `tok:${uid}` };
  const db = fakeDb({
    cutover: true,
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
  const db = fakeDb({ cutover: true, codes: new Map([[preferred, { uid: 'PPX' }]]) });
  const { uid } = await createAccounts({ db, auth, verify }).mintToken({ idToken: 'x' });
  assert.notEqual(uid, preferred);
});

/** R32: email hit must persist the new provider:subject so a later email-less sign-in still maps. */
test('mintToken backfills provider key when email already maps to a uid', async () => {
  const verify = async () => ({ provider: 'google', subject: 'g-new', email: 'shared@x.co' });
  const auth = { createCustomToken: async (uid) => `tok:${uid}` };
  const db = fakeDb({
    cutover: true,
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
    cutover: true,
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

/** R33: signed-in link attaches a second provider; refuses stealing another uid's provider. */
test('linkIdentity attaches a second provider; refuses foreign provider', async () => {
  const auth = { createCustomToken: async (uid) => `tok:${uid}` };
  const db = fakeDb({
    cutover: true,
    profiles: new Map([['SZB', { firstName: 'Dennis' }]]),
    idents: new Map([['apple:a1', { uid: 'SZB' }]]),
  });
  assert.deepEqual(
    await createAccounts({
      db, auth, verify: async () => ({ provider: 'google', subject: 'g1', email: 'd@x.co' }),
    }).linkIdentity({ uid: 'SZB', idToken: 'x' }),
    { ok: true, provider: 'google' },
  );
  assert.equal(db.store['zenIdentities/google:g1']?.uid, 'SZB');
  assert.equal(db.store['zenIdentities/email:d@x.co']?.uid, 'SZB');
  await assert.rejects(
    () => createAccounts({
      db, auth, verify: async () => ({ provider: 'google', subject: 'g1', email: '' }),
    }).linkIdentity({ uid: '80', idToken: 'x' }),
    { code: 'provider_in_use' },
  );
  assert.deepEqual(idpKeys(['apple:a', 'email:x@y.z', 'google:g', 'retired_SZB']), ['apple:a', 'google:g']);
});
