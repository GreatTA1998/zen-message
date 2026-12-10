import assert from 'node:assert/strict';
import test from 'node:test';
import { createCloudApi } from './cloudApi.js';

/** Minimal Firestore REST fake with OCC — same FAILED_PRECONDITION shape as production. */
function fakeFirestore() {
  const docs = new Map();
  let version = 0;
  return async (url, init = {}) => {
    const u = new URL(String(url), 'https://firestore.googleapis.com');
    const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (u.pathname.endsWith(':commit')) {
      const writes = JSON.parse(init.body).writes;
      for (const w of writes) {
        const cur = docs.get(w.update.name), pre = w.currentDocument || {};
        if ((pre.exists === false && cur) || (pre.updateTime && (!cur || cur.updateTime !== pre.updateTime))) {
          return reply(400, { error: { status: 'FAILED_PRECONDITION' } });
        }
      }
      version += 1;
      const commitTime = `2026-01-01T00:00:00.${String(version).padStart(6, '0')}Z`;
      for (const w of writes) docs.set(w.update.name, { fields: w.update.fields, updateTime: commitTime });
      return reply(200, { writeResults: writes.map(() => ({ updateTime: commitTime })), commitTime });
    }
    const name = decodeURIComponent(u.pathname.replace(/^\/v1\//, ''));
    const doc = docs.get(name);
    if (!doc) return reply(404, { error: { status: 'NOT_FOUND' } });
    const mask = u.searchParams.getAll('mask.fieldPaths');
    const fields = mask.length ? Object.fromEntries(Object.entries(doc.fields).filter(([k]) => mask.includes(k))) : doc.fields;
    return reply(200, { name, updateTime: doc.updateTime, ...(Object.keys(fields).length ? { fields } : {}) });
  };
}

test('send under parallel inbox polls: no FAILED_PRECONDITION wall (read-only inbox)', async () => {
  const docId = `race-${Date.now()}`;
  const fetchImpl = fakeFirestore();
  const opts = { fetch: fetchImpl, project: 'demo', apiKey: '', root: 'https://firestore.googleapis.com/v1' };
  const phone = createCloudApi(docId, opts);
  const peer = createCloudApi(docId, opts);
  const apple = await phone('/v1/session', { method: 'POST', body: { provider: 'apple', subject: `a-${docId}` } });
  const google = await peer('/v1/session', { method: 'POST', body: { provider: 'google', subject: `g-${docId}` } });
  await phone('/v1/profile', { token: apple.token, method: 'POST', body: { nickname: 'Ada' } });
  await peer('/v1/profile', { token: google.token, method: 'POST', body: { nickname: 'Gus' } });
  await phone('/v1/contacts', { token: apple.token, method: 'POST', body: { code: google.user.id } });
  await peer('/v1/friend-request/accept', { token: google.token, method: 'POST', body: { contactId: apple.user.id } });

  // Flood inbox polls the way the app does every 4s — must not rewrite live when quiet.
  const polls = Array.from({ length: 24 }, () => phone('/v1/inbox?offset=0', { token: apple.token }));
  const send = peer('/v1/messages', {
    token: google.token,
    method: 'POST',
    body: { clientId: `local-race-${Date.now()}`, contactId: apple.user.id, body: 'race-ok', intent: 'anytime' },
  });
  const [inbox, ...rest] = await Promise.all([send, ...polls]);
  assert.equal(inbox.state.messages.some((m) => m.body === 'race-ok'), true);
  for (const p of rest) assert.ok(p.user);
  const received = await phone('/v1/inbox?offset=0', { token: apple.token });
  assert.equal(received.state.messages.some((m) => m.body === 'race-ok'), true);
});

test('add contact under polls and no-op acks: only the add commits, first try', async () => {
  const docId = `add-${Date.now()}`, fake = fakeFirestore();
  let commits = 0;
  const fetchImpl = (url, init) => { if (String(url).endsWith(':commit')) commits += 1; return fake(url, init); };
  const api = createCloudApi(docId, { fetch: fetchImpl, project: 'demo', apiKey: '', root: 'https://firestore.googleapis.com/v1' });
  const ada = await api('/v1/session', { method: 'POST', body: { provider: 'apple', subject: `a-${docId}` } });
  const gus = await api('/v1/session', { method: 'POST', body: { provider: 'google', subject: `g-${docId}` } });
  const before = commits;
  const noise = Array.from({ length: 12 }, (_, i) => (i % 2
    ? api('/v1/inbox?offset=-480', { token: ada.token })
    : api('/v1/effects/ack', { token: ada.token, method: 'POST', body: { effects: [] } })));
  const [added] = await Promise.all([api('/v1/contacts', { token: ada.token, method: 'POST', body: { code: gus.user.id } }), ...noise]);
  assert.equal(added.contacts.some((c) => c.id === gus.user.id && c.status === 'pending-out'), true);
  assert.equal(commits - before, 1);
});
