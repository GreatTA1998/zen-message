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

test('header wiring: bug report captures the screen, AccountMenu shows the same ID as PlusView, sheet draws over the shot', () => {
  const chat = src('./ChatScreen.js');
  assert.match(chat, /myCode = inbox\?\.user\?\.friendCode \|\| accountId/);
  assert.match(chat, /<AccountMenu userId=\{myCode\}/);
  assert.match(chat, /<PlusView code=\{myCode\}/);
  assert.match(chat, /onReportBug=\{openReport\}/);
  assert.match(chat, /const raw = await snap\(\); setRedacted\(Boolean\(raw\)\); await settle\(\); const masked = raw && \(await snap\(\)\); setRedacted\(false\)/);
  assert.match(chat, /const settle = async \(\) => \{ await frame\(\); await new Promise\(\(done\) => setTimeout\(done, 250\)\); await frame\(\); \};/);
  assert.match(chat, /captureScreen\(\{ format: 'jpg', quality: 0\.85/);
  assert.match(src('./ThreadMessage.js'), /redact \? \(\s*<Text testID="masked-text" style=\{\[styles\.bubbleText, styles\.masked, text && \{ color: text \}\]\}>\{maskText\(message\.body\)\}<\/Text>/);
  assert.match(src('./ThreadMessage.js'), /masked: \{ color: quiet, fontSize: 12/);
  assert.doesNotMatch(src('./ThreadMessage.js'), /masked: \{[^}]*transparent/);
  assert.match(src('./GlassPill.js'), /if \(redact\) return <View style=\{\[\{ backgroundColor: paper \}, style\]\} \{\.\.\.props\} \/>;/);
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
  const sheet = src('./BugReportSheet.js');
  assert.match(sheet, /<Toggle testID="bug-unmask" label=\{plain \? 'Reveal messages' : 'Mask all messages'\} icon="eye" value=\{!plain\}[^\n]*text=\{plain \? 'Reveal messages' : 'Mask all messages'\}/);
  assert.doesNotMatch(sheet, /Messages visible|Messages hidden|Show messages/);
  assert.match(sheet, /thumbWrap: \{ width: 140, aspectRatio: 9 \/ 19\.5/);
  assert.match(sheet, /note: \{ height: 112,/);
  assert.ok(sheet.indexOf('bug-card') < sheet.indexOf('bug-note') && sheet.indexOf('bug-note') < sheet.indexOf('bug-send'));
  for (const id of ['bug-shot', 'bug-draw', 'bug-shot-clear']) assert.ok(sheet.includes('testID="' + id + '"'), id);
  assert.doesNotMatch(sheet, /badge|styles\.clear|beside the screenshot/);
  assert.ok(src('./ChatScreen.js').includes('<ModeSwitch focused={focused} onChange={onToggleFocus} />'));
  const modeSwitch = src('./ModeSwitch.js');
  assert.ok(modeSwitch.includes("['Summary', 'Notified by all'].map"));
  assert.ok(modeSwitch.includes('accessibilityRole="tab"'));
  assert.ok(modeSwitch.includes('<NotifyAllIcon mode={mode}'));
  assert.ok(modeSwitch.includes(`name="star" size={24} color={mode === 'dark' ? '#F59E0B' : '#D97706'}`));
  assert.doesNotMatch(src('./ChatScreen.js'), /next === 'relaxed'\) flashNotice/);
  const pick = src('./ChatScreen.js');
  const tap = pick.slice(pick.indexOf('const pickContact'), pick.indexOf('const clearNotice'));
  assert.match(tap, /onNotifyAll\(!notifyOn\); if \(!notifyOn\) flashNotice\(/);
  assert.match(pick, /id: 'contact-notify'[^\n]*onNotifyAll\(next, c\); if \(next\) flashNotice\(/);
  assert.equal((tap.match(/will notify you/g) || []).length, 1);
  assert.equal((pick.match(/will notify you/g) || []).length, 2);
  assert.match(src('./ChatScreen.js'), /<FlatList [^\n]*key=\{selectedContactId \+ ':' \+ fontScale\}/);
});

test('hidden text becomes password-style dots: every non-space character, spaces and line breaks kept', async () => {
  const { maskText } = await import('./messageBubble.js');
  assert.equal(maskText('Hi there\nok'), '●● ●●●●●\n●●');
  assert.equal(maskText('  a  b '), '  ●  ● ');
  assert.equal(maskText(''), '');
  assert.equal(maskText(null), '');
  assert.doesNotMatch(maskText('secret'), /[a-z]/i);
});

test('masked capture swaps live Liquid Glass for an opaque paper surface and waits for it to settle', () => {
  const glass = src('./GlassPill.js'), chat = src('./ChatScreen.js');
  assert.match(glass, /redact = useContext\(Redact\)/);
  assert.ok(glass.indexOf('if (redact)') < glass.indexOf('if (liquid)'), 'opaque branch comes before GlassView');
  assert.match(chat, /<GlassPill pointerEvents="none" testID="top-sheet" style=\{StyleSheet\.absoluteFill\} \/>/);
  assert.match(chat, /<Redact\.Provider value=\{redacted\}>/);
  assert.doesNotMatch(src('./ComposerFooter.js'), /GlassView/);
});

test('screenshot drawing defaults to bright iOS red so ink is legible on dark-mode screenshots; sticker drawing stays ink', async () => {
  const draw = src('./DrawModal.js'), exportSrc = src('./stickerExport.js');
  assert.equal(draw.match(/stroke=\{color \?\? pathProps\.stroke\}/g).length, 3);
  assert.match(draw, /color = backgroundUri \? '#FF3B30' : undefined \}\) \{/);
  assert.match(draw, /<DrawSurface[^\n]*color=\{color\} \/>/);
  assert.match(draw, /stroke=\{color \?\? pathProps\.stroke\}/);
  assert.match(draw, /paintStrokes\(ink\.getContext\('2d'\), strokes, w, h, null, '#FF3B30'\)/);
  assert.match(draw, /pathProps = \{ stroke: light\.ink,/);
  assert.match(src('./ComposerFooter.js'), /<DrawModal visible=\{drawOpen\} onCancel/);
  const { paintStrokes } = await import('./stickerExport.js');
  const seen = [], ctx = { clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, set strokeStyle(v) { seen.push(v); } };
  paintStrokes(ctx, [], 10, 10); paintStrokes(ctx, [], 10, 10, null, '#FF3B30');
  assert.deepEqual(seen, ['#1c1c1c', '#FF3B30']);
  assert.match(exportSrc, /color = ink\) \{/);
});
