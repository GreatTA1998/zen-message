import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { contactReportBody } from './bugReport.js';
import { toInbox } from './data/useInbox.js';

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const screen = src('./ChatScreen.js'), strip = src('./ContactStrip.js'), request = src('./FriendRequestView.js'), thread = src('./ThreadMessage.js'), actions = src('./data/actions.js');

test('a contact report carries the note, who was reported, whether they were blocked and the recent chat', () => {
  assert.equal(
    contactReportBody('  spam  ', { id: '914702', name: 'SimB', block: true, recent: ['914702: buy now', 'me: no'] }),
    'spam\n—\nreport: person\nreported: 914702 (SimB)\nblocked: yes\nrecent: \n914702: buy now\nme: no',
  );
  assert.equal(contactReportBody('', { id: 'G1000', name: 'Crew', group: true }), '—\nreport: group\nreported: G1000 (Crew)');
});

test('the inbox keeps blocked people off the strip, lists them for unblocking, and hides their latest message', () => {
  const inbox = toInbox({
    uid: '07', profile: {}, settings: { mode: 'batched' },
    edges: [{ id: '42', status: 'active' }, { id: '43', status: 'blocked', notifyAll: true }],
    peers: { 42: { firstName: 'Gus' }, 43: { firstName: 'Bo' } },
    messages: [{ id: 'a', from: '43', to: '07', body: 'x', createdAt: 1 }, { id: 'b', from: '42', to: '07', body: 'y', createdAt: 2 }],
  });
  assert.deepEqual(inbox.contacts.map((c) => c.id), ['42']);
  assert.deepEqual(inbox.blocked, [{ id: '43', firstName: 'Bo' }]);
  assert.deepEqual(inbox.state.messages.map((m) => m.id), ['b']);
});

test('block and report live on the request card, the long-press contact menu and the group sheet, never on a message', () => {
  assert.match(request, /testID="friend-block"[\s\S]*testID="friend-report"/);
  assert.match(screen, /onBlock=\{\(\) => withRequestBusy\(async \(\) => flashNotice\(await block\(contact\), true\)\)\} onReport=\{\(\) => setReporting\(\{ id: contact\.id/);
  assert.match(strip, /onLongPress=\{\(\) => armDrag\(item, id, index\)\}[\s\S]*|cells\.current\[id\][\s\S]*onHoldRef\.current\?\.\(item, /);
  assert.match(screen, /id: 'contact-report'[\s\S]*id: 'contact-block'/);
  assert.match(screen, /<ReportSheet key=\{reporting\.id\} name=\{reporting\.name\} canBlock=\{Boolean\(reporting\.canBlock\)\}/);
  assert.match(src('./GroupSheet.js'), /testID="group-report"[\s\S]*testID="group-leave"/);
  assert.match(src('./ChatSettings.js'), /'blocked-people'[\s\S]*'unblock-' \+ p\.id/);
  assert.doesNotMatch(thread, /Report|Block/);
});

test('reports reuse the bug-report delivery to ID 55; "Report and block" blocks only after the report is accepted', () => {
  assert.equal((screen.match(/deliverReport\(/g) || []).length, 1, 'one delivery path for bug reports and contact reports');
  assert.match(screen, /text\.startsWith\('Thanks'\) \? \(alsoBlock \? await block\(/);
  assert.match(screen, /recent: await recentContext\(c\.id\)\.catch\(\(\) => \[\]\)/);
});

test('block, unblock, leave and the report context go through the host / the existing thread query; adding a blocked person says so', () => {
  assert.match(actions, /host\('\/api\/block', \{ peer: normalizeId\(id\), blocked \}/);
  assert.match(actions, /host\('\/api\/groups', \{ groupId: normalizeId\(id\), leave: true \}/);
  assert.match(actions, /threadQuery\(db\(\), me, normalizeId\(id\)\)/);
  assert.match(actions, /status === 'blocked'\) fail\('blocked'\)/);
  assert.match(src('../App.js'), /error\.code === 'blocked'/);
  assert.doesNotMatch(actions, /status: 'blocked'/, 'the client never writes a blocked edge: only the host does, so no rules deploy is needed');
});
