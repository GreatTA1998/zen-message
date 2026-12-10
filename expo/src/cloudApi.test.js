import assert from 'node:assert/strict';
import test from 'node:test';
import { createCloudApi, createFirestoreStorage } from './cloudApi.js';
import { accountCode } from './people.js';

const DOC = 'live';

async function removeSubjects(subjects) {
  const storage = createFirestoreStorage(DOC);
  await storage.transact(async (store) => {
    const raw = await store.getItem('zen-message.device');
    const state = raw ? JSON.parse(raw) : { users: {}, sessions: {} };
    const drop = new Set(
      Object.entries(state.users)
        .filter(([, user]) => subjects.has(`${user.provider}:${user.subject}`))
        .map(([id]) => id)
    );
    if (!drop.size) return;
    for (const id of drop) delete state.users[id];
    for (const [token, id] of Object.entries(state.sessions || {})) {
      if (drop.has(id)) delete state.sessions[token];
    }
    for (const user of Object.values(state.users)) {
      user.contacts = (user.contacts || []).filter((item) => !drop.has(item.id));
      user.messages = (user.messages || []).filter((item) => !drop.has(item.contactId));
      if (drop.has(user.contactId)) user.contactId = user.contacts[0]?.id ?? null;
    }
    await store.setItem('zen-message.device', JSON.stringify(state));
  });
}

// Writes to the PRODUCTION Firestore document. Opt-in only: npm run test:live (ZEN_LIVE_TESTS=1).
test('a phone and a browser share the live hosted store', { skip: process.env.ZEN_LIVE_TESTS !== '1' && 'live production store; set ZEN_LIVE_TESTS=1' }, async () => {
  const stamp = `hosted-${Date.now()}`;
  const appleSubject = `${stamp}-apple`;
  const googleSubject = `${stamp}-google`;
  const subjects = new Set([`apple:${appleSubject}`, `google:${googleSubject}`]);
  const phone = createCloudApi(DOC);
  const web = createCloudApi(DOC);
  try {
    const apple = await phone('/v1/session', {
      method: 'POST',
      body: { provider: 'apple', subject: appleSubject },
    });
    const google = await web('/v1/session', {
      method: 'POST',
      body: { provider: 'google', subject: googleSubject },
    });
    await phone('/v1/profile', { token: apple.token, method: 'POST', body: { nickname: 'Ada' } });
    await web('/v1/profile', { token: google.token, method: 'POST', body: { nickname: 'Gus' } });
    const appleAgain = await phone('/v1/session', {
      method: 'POST',
      body: { provider: 'apple', subject: appleSubject },
    });
    assert.equal(apple.user.id, accountCode('apple', appleSubject));
    assert.equal(appleAgain.user.id, apple.user.id);
    assert.equal(google.user.id, accountCode('google', googleSubject));
    assert.notEqual(apple.user.id, google.user.id);
    await phone('/v1/contacts', { token: apple.token, method: 'POST', body: { code: google.user.id } });
    await web('/v1/friend-request/accept', { token: google.token, method: 'POST', body: { contactId: apple.user.id } });
    await phone('/v1/messages', {
      token: apple.token,
      method: 'POST',
      body: { contactId: google.user.id, body: 'hello from the phone', intent: 'realtime' },
    });
    const inbox = await web('/v1/inbox?offset=0', { token: google.token });
    assert.equal(
      inbox.contacts.some((item) => item.id === apple.user.id && item.firstName === 'Ada' && item.status === 'active'),
      true
    );
    assert.equal(inbox.state.contactId, apple.user.id);
    assert.equal(
      inbox.state.messages.some((message) => message.body === 'hello from the phone' && message.visible),
      true
    );
  } finally {
    await removeSubjects(subjects);
  }
});

// Fresh sign-in → inbox settle → outbox send → sign-in again → send (Elton "Sending…" after #112/#113).
test('fresh sign-in settle send then signed-in-again send (outbox path)', { skip: process.env.ZEN_LIVE_TESTS !== '1' && 'live production store; set ZEN_LIVE_TESTS=1' }, async () => {
  const { createOutbox } = await import('./outbox.js');
  const stamp = `relogin-send-${Date.now()}`;
  const appleSubject = `${stamp}-apple`;
  const googleSubject = `${stamp}-google`;
  const subjects = new Set([`apple:${appleSubject}`, `google:${googleSubject}`]);
  const api = createCloudApi(DOC);
  const media = () => { const m = new Map(); return { put: async (i, v) => m.set(i, v), get: async (i) => m.get(i) || null, remove: async (i) => m.delete(i) }; };
  const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));

  async function settleAndSend(subject, peerId, body) {
    const session = await api('/v1/session', { method: 'POST', body: { provider: 'apple', subject } });
    // Mirror App bindSession: seed then await first inbox (login busy covers this).
    let inbox = { user: session.user, contacts: [], state: { messages: [] } };
    inbox = await api('/v1/inbox?offset=0', { token: session.token });
    assert.ok(inbox.contacts.some((c) => c.id === peerId), 'inbox settled with peer');
    const ownerId = inbox.user.id;
    let disk = null;
    const box = createOutbox({
      load: async () => (disk ? JSON.parse(disk).items : []),
      save: async (items) => { disk = items.length ? JSON.stringify({ ownerId, items }) : null; },
      media: media(),
      send: async (item) => api('/v1/messages', {
        token: session.token,
        method: 'POST',
        body: { clientId: item.id, contactId: item.contactId, body: item.body, intent: item.intent || 'anytime' },
      }),
    });
    const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await box.enqueue({
      id, contactId: peerId, contactName: 'peer', body, photo: null, sticker: null,
      intent: 'anytime', createdAt: Date.now(), visible: true, releaseAt: null, direction: 'out',
    });
    const t0 = Date.now();
    while (Date.now() - t0 < 25_000) {
      if (!box.snapshot().find((r) => r.id === id)) return { session, id, body };
      await tick(80);
    }
    assert.fail(`outbox stuck: ${JSON.stringify(box.snapshot())}`);
  }

  try {
    const apple = await api('/v1/session', { method: 'POST', body: { provider: 'apple', subject: appleSubject } });
    const google = await api('/v1/session', { method: 'POST', body: { provider: 'google', subject: googleSubject } });
    await api('/v1/profile', { token: apple.token, method: 'POST', body: { nickname: 'Ada' } });
    await api('/v1/profile', { token: google.token, method: 'POST', body: { nickname: 'Gus' } });
    await api('/v1/contacts', { token: apple.token, method: 'POST', body: { code: google.user.id } });
    await api('/v1/friend-request/accept', { token: google.token, method: 'POST', body: { contactId: apple.user.id } });

    const first = await settleAndSend(appleSubject, google.user.id, `first-${stamp}`);
    const second = await settleAndSend(appleSubject, google.user.id, `second-${stamp}`);
    const peerInbox = await api('/v1/inbox?offset=0', { token: google.token });
    assert.equal(peerInbox.state.messages.some((m) => m.body === first.body), true);
    assert.equal(peerInbox.state.messages.some((m) => m.body === second.body), true);
  } finally {
    await removeSubjects(subjects);
  }
});
