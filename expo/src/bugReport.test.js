import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { FEEDBACK_CODE, deliverReport, reportBody, reportShot } from './bugReport.js';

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
  assert.match(chat, /testID="bug-report-button"[^\n]*onPress=\{openReport\}[^\n]*backgroundColor: well[^\n]*message-circle/);
  assert.match(chat, /const raw = await snap\(\); setRedacted\(Boolean\(raw\)\); await frame\(\); const masked = raw && \(await snap\(\)\); setRedacted\(false\)/);
  assert.match(chat, /captureScreen\(\{ format: 'jpg', quality: 0\.85/);
  assert.match(src('./ThreadMessage.js'), /\{redact \? <Text style=\{styles\.bubbleText\}><Text style=\{styles\.masked\}>\{message\.body\}<\/Text><\/Text> : <>\{web \?/);
  assert.match(src('./ThreadMessage.js'), /masked: \{ color: 'transparent'/);
  assert.match(src('./ThreadMessage.js'), /\{redact \? null : uri \? <Image/);
  assert.match(src('./ContactStrip.js'), /name = redact \? '••'/);
  assert.match(src('./BugReportSheet.js'), /<DrawModal visible=\{drawing\} backgroundUri=\{shot\}/);
  assert.doesNotMatch(src('./PlusView.js'), /returnKeyType/);
});

test('screenshot is opt-in: nothing until attached, masked by default, show-text and drawing pick the version', () => {
  const shots = { raw: 'R', masked: 'M' };
  assert.equal(reportShot(shots), null);
  assert.equal(reportShot(null), null);
  assert.equal(reportShot({ ...shots, attached: true }), 'M');
  assert.equal(reportShot({ ...shots, attached: true, plain: true }), 'R');
  assert.equal(reportShot({ ...shots, attached: true, plain: true, drawn: 'D' }), 'D');
  assert.equal(reportShot({ ...shots, attached: false, drawn: 'D' }), null);
});

test('not attached: note + diagnostics go as plain text, no image is uploaded', async () => {
  let uploaded = 0;
  const d = deps({ shot: reportShot({ raw: 'R', masked: 'M' }), photo: async () => { uploaded += 1; return 'p'; }, contacts: [{ id: 'PPX', status: 'active' }] });
  assert.equal(await deliverReport(d), 'Thanks — sent to Elton');
  assert.equal(d.log[0][1].photo, null);
  assert.equal(uploaded, 0);
});

test('bug-report show/hide uses the shared Toggle; list remounts when the font scale changes (stale TextInput measure)', () => {
  assert.match(src('./BugReportSheet.js'), /<Toggle testID="bug-unmask"[^\n]*Messages visible/);
  assert.match(src('./ChatScreen.js'), /<Toggle testID="mode-toggle" label="Open to all messages" value=\{!focused\}[^\n]*icon="star" onColor="#E5A00D"/);
  assert.doesNotMatch(src('./ChatScreen.js'), /next === 'relaxed'\) flashNotice/);
  const pick = src('./ChatScreen.js');
  const tap = pick.slice(pick.indexOf('const pickContact'), pick.indexOf('const clearNotice'));
  assert.match(tap, /onNotifyAll\(!notifyOn\); if \(!notifyOn\) flashNotice\(/);
  assert.equal((pick.match(/will notify you/g) || []).length, 1);
  assert.match(src('./ChatScreen.js'), /<FlatList key=\{selectedContactId \+ ':' \+ fontScale\}/);
});
