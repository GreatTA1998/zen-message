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
