// Runs only against the Firebase emulators (never production):
//   firebase emulators:start --only auth,firestore,storage --project demo-zen     (repo root firebase.json + storage.rules)
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//     ZEN_EMULATOR_PROJECT=demo-zen npm run test:emulator
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCloudApi, createFirestoreStorage } from './cloudApi.js';
import { createStorageMedia } from './mediaStorage.js';
import { isMediaRef } from './mediaRef.js';

const { FIRESTORE_EMULATOR_HOST: FS, FIREBASE_STORAGE_EMULATOR_HOST: ST, FIREBASE_AUTH_EMULATOR_HOST: AU } = process.env;
const project = process.env.ZEN_EMULATOR_PROJECT || 'demo-zen';
const skip = !(FS && ST && AU) && 'Firebase emulator hosts not set';
const DOC_LIMIT = 1048487; // max bytes of a Firestore string field / ~1 MiB document
const fsOpts = { host: `http://${FS}`, project, authorization: 'Bearer owner' }; // emu-* docs are outside firestore.rules
const anon = async () => { const r = await (await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) })).json(); return { uid: r.localId, token: r.idToken }; };
const media = (auth) => createStorageMedia({ bucket: `${project}.appspot.com`, host: `http://${ST}`, auth });
const png = (bytes, seed) => { const b = Buffer.alloc(bytes); let x = seed; for (let i = 0; i < bytes; i += 1) { x = (x * 1103515245 + 12345) & 0x7fffffff; b[i] = x & 0xff; } return `data:image/png;base64,${b.toString('base64')}`; };
const user = (id) => ({ mode: 'batched', dayHour: 23, dayMinute: 5, contactId: null, messages: [], digest: null, id, provider: 'apple', subject: `s-${id}`, identities: [{ provider: 'apple', subject: `s-${id}` }], email: '', firstName: id, onboarded: true, pushToken: null, offsetMinutes: -540, contacts: [], pendingEffects: [] });
async function seed(docId, fillTo) {
  const users = { AAA: user('AAA'), BBB: user('BBB') };
  users.AAA.contacts = [{ id: 'BBB', status: 'active' }]; users.BBB.contacts = [{ id: 'AAA', status: 'active' }];
  const state = { users, sessions: { tokA: 'AAA', tokB: 'BBB' }, filler: 'x'.repeat(Math.max(0, fillTo - 600)) };
  await createFirestoreStorage(docId, fsOpts).transact(async (store) => store.setItem('zen-message.device', JSON.stringify(state)));
}
const stateBytes = async (docId) => { let n = 0; await createFirestoreStorage(docId, fsOpts).transact(async (store) => { n = Buffer.byteLength((await store.getItem()) || ''); }); return n; };
const send = (api, clientId, sticker) => api('/v1/messages', { token: 'tokA', method: 'POST', body: { clientId, contactId: 'BBB', body: '', sticker, intent: 'realtime' } });

test('12 big drawings send into a nearly full state doc via Storage; the recipient gets identical bytes', { skip }, async () => {
  const docId = `emu-${Date.now()}`;
  await seed(docId, 757000); // production-sized state (Nov 2026)
  const me = await anon();
  const phone = createCloudApi(docId, { ...fsOpts, media: media(async () => me) }), friend = createCloudApi(docId, { ...fsOpts, media: media(anon) });
  const sent = [];
  for (let i = 0; i < 12; i += 1) { const s = png(128000, i + 1); await send(phone, `big-${i}`, s); sent.push(s); } // ~170k base64 each; ~4 MB if inline
  await send(phone, 'big-0', sent[0]); // a retry of the same message is idempotent
  assert.ok((await stateBytes(docId)) < DOC_LIMIT);
  const inbox = await friend('/v1/inbox?offset=-540', { token: 'tokB' });
  assert.equal(inbox.state.messages.filter((m) => m.id === 'big-0').length, 1);
  for (let i = 0; i < 12; i += 1) {
    const m = inbox.state.messages.find((x) => x.id === `big-${i}`);
    assert.ok(isMediaRef(m.sticker) && m.sticker.includes(`media/${me.uid}/big-${i}-s.png`));
    const url = await friend.media(m.sticker);
    assert.equal(Buffer.from(await (await fetch(url)).arrayBuffer()).toString('base64'), sent[i].split(',')[1]);
  }
});

test('with Storage unavailable (no Firebase identity) a small drawing still sends inline', { skip }, async () => {
  const docId = `emu-fallback-${Date.now()}`;
  await seed(docId, 1000);
  const phone = createCloudApi(docId, { ...fsOpts, media: media(async () => null) });
  const s = png(3000, 9);
  await send(phone, 'inline-1', s);
  const m = (await createCloudApi(docId, fsOpts)('/v1/inbox?offset=-540', { token: 'tokB' })).state.messages.find((x) => x.id === 'inline-1');
  assert.equal(m.sticker, s);
});
