// Runs only against the Firestore emulator:
//   firebase emulators:start --only firestore --project demo-zen   (then)
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run test:emulator
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCloudApi, createFirestoreStorage } from './cloudApi.js';

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const opts = { host: `http://${HOST}`, project: 'demo-zen' };
const DOC_LIMIT = 1048487; // max bytes of a Firestore string field / ~1 MiB document
const b64 = (n, seed) => { let s = '', x = seed; const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; while (s.length < n) { x = (x * 1103515245 + 12345) & 0x7fffffff; s += abc[x % 64]; } return s; };
const png = (n, seed = 7) => `data:image/png;base64,${b64(n, seed)}`;
const user = (id) => ({ mode: 'batched', dayHour: 23, dayMinute: 5, contactId: null, messages: [], digest: null, id, provider: 'apple', subject: `s-${id}`, identities: [{ provider: 'apple', subject: `s-${id}` }], email: '', firstName: id, onboarded: true, pushToken: null, offsetMinutes: -540, contacts: [], pendingEffects: [] });

async function seed(docId, fillTo) {
  const users = { AAA: user('AAA'), BBB: user('BBB') };
  users.AAA.contacts = [{ id: 'BBB', status: 'active' }]; users.BBB.contacts = [{ id: 'AAA', status: 'active' }];
  const state = { users, sessions: { tokA: 'AAA', tokB: 'BBB' }, filler: 'x'.repeat(Math.max(0, fillTo - 600)) };
  await createFirestoreStorage(docId, opts).transact(async (store) => store.setItem('zen-message.device', JSON.stringify(state)));
}
const stateBytes = async (docId) => { let n = 0; await createFirestoreStorage(docId, opts).transact(async (store) => { n = Buffer.byteLength((await store.getItem()) || ''); }); return n; };

test('big drawings send into a nearly full shared state doc, and resolve for the recipient', { skip: !HOST && 'FIRESTORE_EMULATOR_HOST not set' }, async () => {
  const docId = `emu-${Date.now()}`;
  await seed(docId, 757000); // production-sized state (Nov 2026)
  const phone = createCloudApi(docId, opts), friend = createCloudApi(docId, opts);
  const sent = [];
  for (let i = 0; i < 12; i += 1) { // 12 × 170 KB would be ~4 MB inline — far over the 1 MiB doc limit
    const sticker = png(170458, i + 1);
    await phone('/v1/messages', { token: 'tokA', method: 'POST', body: { clientId: `big-${i}`, contactId: 'BBB', body: '', sticker, intent: 'realtime' } });
    sent.push(sticker);
  }
  assert.ok((await stateBytes(docId)) < DOC_LIMIT);
  const inbox = await friend('/v1/inbox?offset=-540', { token: 'tokB' });
  for (let i = 0; i < 12; i += 1) {
    const m = inbox.state.messages.find((x) => x.id === `big-${i}`);
    assert.equal(await friend.media(m.sticker), sent[i]);
  }
});
