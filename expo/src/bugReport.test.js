import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { FEEDBACK_CODE, deliverReport, reportBody } from './bugReport.js';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const deps = (over = {}) => {
  const log = [];
  return { log, body: 'b', shot: null, me: 'abc', contacts: [], resolve: async () => 'PPX', connect: async () => log.push(['connect']), add: async (c) => log.push(['add', c]), copy: async (t) => log.push(['copy', t]), photo: async (s) => 'p:' + s, enqueue: async (i) => log.push(['send', i]), ...over };
};

test('report body: note first, then non-empty diagnostics', () => {
  assert.equal(reportBody('  it froze ', { os: 'ios 26', panel: 'chat', empty: '', none: null }), 'it froze\n—\nos: ios 26\npanel: chat');
  assert.equal(reportBody('', { os: 'ios' }), '—\nos: ios');
});

test('reports go to Elton (ID 55): active edge sends through the outbox with the screenshot', async () => {
  assert.equal(FEEDBACK_CODE, '55');
  const d = deps({ shot: 'data:image/jpeg;base64,x', contacts: [{ id: 'PPX', status: 'active', firstName: 'Elton' }] });
  assert.equal(await deliverReport(d), 'Thanks — sent to Elton');
  const [[kind, item]] = d.log;
  assert.equal(kind, 'send');
  assert.equal(item.contactId, 'PPX');
  assert.equal(item.photo, 'p:data:image/jpeg;base64,x');
  assert.equal(item.body, 'b');
});

test('not connected: the host auto-accepts, then the report sends on the same tap (pending-in too)', async () => {
  for (const contacts of [[], [{ id: 'PPX', status: 'pending-in' }], [{ id: 'PPX', status: 'pending-out' }]]) {
    const d = deps({ contacts });
    assert.equal(await deliverReport(d), 'Thanks — sent to Elton');
    assert.deepEqual(d.log.map((l) => l[0]), ['connect', 'send']);
  }
  const active = deps({ contacts: [{ id: 'PPX', status: 'active' }] });
  await deliverReport(active);
  assert.deepEqual(active.log.map((l) => l[0]), ['send']);
});

test('host connect fails: fall back to a normal friend request and do not send', async () => {
  const d = deps({ connect: async () => { throw new Error('host_unreachable'); } });
  assert.match(await deliverReport(d), /Asked Elton to connect/);
  assert.deepEqual(d.log, [['add', '55']]);
});

test('Elton reporting from his own account copies the report instead of messaging himself', async () => {
  const self = deps({ me: 'PPX' });
  assert.match(await deliverReport(self), /copied/);
  assert.deepEqual(self.log, [['copy', 'b']]);
  await assert.rejects(deliverReport(deps({ resolve: async () => null })), /feedback_unresolved/);
});

test('header wiring: bug icon captures the screen, AccountMenu shows the same ID as PlusView, sheet draws over the shot', () => {
  const chat = src('./ChatScreen.js');
  assert.match(chat, /myCode = inbox\?\.user\?\.friendCode \|\| accountId/);
  assert.match(chat, /<AccountMenu userId=\{myCode\}/);
  assert.match(chat, /<PlusView code=\{myCode\}/);
  assert.match(chat, /testID="bug-report-button"[^\n]*captureScreen\(\{ format: 'jpg', quality: 0\.85/);
  assert.match(src('./BugReportSheet.js'), /<DrawModal visible=\{drawing\} backgroundUri=\{shot\}/);
  assert.doesNotMatch(src('./PlusView.js'), /returnKeyType/);
});
