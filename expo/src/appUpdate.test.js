import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { APPLIED_UPDATE_NOTICE_MS, RESTART_HINT, UPDATE_NOTICE_MS, bannerFromNative, releaseFacts, runningLabel, updateTitle } from './appUpdate.js';

const expo = { version: '1.0.0', ios: { buildNumber: '13' } };
const createdAt = new Date('2026-12-10T08:54:00.000Z'); // Asia/Taipei 16:54
const label = runningLabel(expo, createdAt, 'ffffffff-1111-2222-3333-444444444444');
const base = {
  updateId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', isEmbeddedLaunch: false,
  lastSeenId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  isChecking: false, isDownloading: false, isUpdatePending: false,
};
const FORBIDDEN = /\b(reloadAsync|fetchUpdateAsync|checkForUpdateAsync|applyReadyUpdate)\s*\(/;
const AUTO_FORBIDDEN = /\b(fetchUpdateAsync|checkForUpdateAsync|applyReadyUpdate)\s*\(/;
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('runningLabel matches banner/menu id; releaseFacts feeds the menu diagnostics', () => {
  assert.deepEqual(releaseFacts(expo, createdAt, 'ffffffff-x', '22'), { version: '1.0.0', build: '22', when: 'Dec 10 16:54', hash: 'ffffffff' });
  assert.deepEqual(releaseFacts(expo, null, null), { version: '1.0.0', build: '13', when: null, hash: 'embedded' });
  assert.equal(label, '1.0.0 (13) · Dec 10 16:54 · ffffffff');
  assert.equal(runningLabel(expo, null, null), '1.0.0 (13) · embedded');
  assert.equal(runningLabel({ version: '1.0.0', android: { versionCode: 7 } }, createdAt, '40191bf8-x'), '1.0.0 (7) · Dec 10 16:54 · 40191bf8');
  assert.equal(runningLabel(expo, createdAt, 'ffffffff-x', '13'), '1.0.0 (13) · Dec 10 16:54 · ffffffff');
  assert.match(read('../App.js'), /withDiag\(/);
  assert.match(read('../App.js'), /runningLabel\(/);
});

test('idle → null', () => assert.equal(bannerFromNative(base), null));

test('checking / downloading / pending copy unchanged', () => {
  assert.deepEqual(bannerFromNative({ ...base, isChecking: true }), { kind: 'checking', text: 'Checking for update…', ms: null, spin: true });
  assert.deepEqual(bannerFromNative({ ...base, isDownloading: true }), { kind: 'downloading', text: 'Downloading update…', ms: null, spin: true });
  assert.deepEqual(bannerFromNative({ ...base, isUpdatePending: true }), { kind: 'pending', text: 'Update ready', action: 'restart', ms: null, spin: false });
});

test('applied is plain words (no build, date or hash); priority; embedded skip', () => {
  const b = bannerFromNative({ ...base, updateId: 'ffffffff-1111-2222-3333-444444444444', lastSeenId: 'old' });
  assert.deepEqual(b, { kind: 'applied', text: 'App updated.', ms: APPLIED_UPDATE_NOTICE_MS, spin: false });
  assert.doesNotMatch(b.text, /You're on the|on the lat/);
  assert.equal(bannerFromNative({ ...base, updateId: 'new', lastSeenId: 'old', isUpdatePending: true, isDownloading: true, isChecking: true }).kind, 'applied');
  assert.equal(bannerFromNative({ ...base, isUpdatePending: true, isDownloading: true, isChecking: true }).kind, 'pending');
  assert.equal(bannerFromNative({ ...base, isDownloading: true, isChecking: true }).kind, 'downloading');
  assert.equal(bannerFromNative({ ...base, isEmbeddedLaunch: true, lastSeenId: null, updateId: 'aaa' }), null);
  assert.equal(bannerFromNative({ ...base, updateId: null, lastSeenId: null }), null);
});

test('snackbar title on download, pending, and applied; checking stays generic', async () => {
  const titled = 'Adds font size and bold in the menu';
  const manifest = { extra: { expoClient: { extra: { updateTitle: titled } } } };
  assert.equal(updateTitle(manifest), titled);
  assert.equal(updateTitle({ extra: { expoClient: { extra: {} } } }), '');
  assert.deepEqual(bannerFromNative({ ...base, isDownloading: true, title: titled }), {
    kind: 'downloading', text: `${titled}. Downloading update…`, ms: null, spin: true,
  });
  assert.deepEqual(bannerFromNative({ ...base, isUpdatePending: true, title: titled }), {
    kind: 'pending', text: 'Update ready', action: 'restart', ms: null, spin: false,
  });
  const applied = bannerFromNative({ ...base, updateId: 'ffffffff-1111-2222-3333-444444444444', lastSeenId: 'old', title: titled });
  assert.equal(applied.text, `Updated: ${titled}`);
  const plain = bannerFromNative({ ...base, updateId: 'ffffffff-1111', lastSeenId: 'old' });
  for (const part of ['1.0.0', '(13)', 'Dec 10', 'ffffffff', ' · ']) assert.ok(!applied.text.includes(part) && !plain.text.includes(part), part);
  assert.equal(bannerFromNative({ ...base, isChecking: true, title: titled }).text, 'Checking for update…');
  assert.equal(bannerFromNative({ ...base, isDownloading: true }).text, 'Downloading update…');
  assert.equal(bannerFromNative({ ...base, isUpdatePending: true }).text, 'Update ready');
  const banner = read('./UpdateBanner.js');
  assert.match(banner, /u\.isDownloading \|\| u\.isUpdatePending/);
  assert.match(banner, /downloadedUpdate \|\| u\.availableUpdate/);
  assert.match(banner, /cr\?\.manifest/);
  assert.match(read('../scripts/eas-update.sh'), /OTA_TITLE/);
  assert.match(read('../app.config.js'), /OTA_TITLE/);
  assert.equal((await import('../fingerprint.config.js')).default.fileHookTransform({ type: 'contents', id: 'expoConfig' }, '{"extra":{"googleIosClientId":"ios","updateTitle":"Shows"}}', true), '{"extra":{"googleIosClientId":"ios"}}');
});

test('no forbidden update APIs; UpdateBanner + menu share runningLabel', () => {
  assert.match(RESTART_HINT, /Tap to restart/i);
  assert.doesNotMatch(read('./ChatSettings.js'), /UPDATE_EXPLAIN|app-build-explain/);
  assert.doesNotMatch(read('./ChatSettings.js'), /updateTitle|app-build-line|app-build-title/);
  for (const p of ['../App.js', './boot.js', './bootPhase.js', './appUpdate.js', './ChatSettings.js', './Snackbar.js']) {
    assert.doesNotMatch(read(p), FORBIDDEN);
  }
  // UpdateBanner may reload only from the tap handler: no automatic check/fetch, and reloadAsync never inside an effect or AppState path.
  const ub = read('./UpdateBanner.js');
  assert.doesNotMatch(ub, AUTO_FORBIDDEN);
  assert.doesNotMatch(ub, /AppState/);
  assert.equal((ub.match(/reloadAsync\s*\(/g) || []).length, 1);
  const restartBody = ub.slice(ub.indexOf('const restart = async () => {'), ub.indexOf('if (!banner || hide)'));
  assert.match(restartBody, /await Updates\.reloadAsync\(\)/);
  for (const effect of ub.match(/useEffect\(\(\) => \{[\s\S]*?\}, \[[^\]]*\]\);/g) || []) assert.doesNotMatch(effect, /reloadAsync|restart/);
  assert.match(ub, /action=\{tappable \? \{ label: 'Restart', busyLabel: 'Restarting…', busy: restarting, onPress: restart, accessibilityHint: RESTART_HINT \} : undefined\}/);
  assert.doesNotMatch(ub, /\sonPress=/);
  assert.match(read('./UpdateBanner.js'), /Updates\.useUpdates\(/);
  assert.doesNotMatch(read('./UpdateBanner.js'), /runningLabel/);
  assert.match(read('./BugReportSheet.js'), /releaseFacts\(expo, Updates\.createdAt, Updates\.updateId, Constants\.nativeBuildVersion\)/);
  assert.doesNotMatch(read('./UpdateBanner.js'), /stickyApplied|setUpdateNotice|noticeForLaunch/);
  assert.doesNotMatch(read('../App.js'), /noticeForLaunch|updateNotice|APPLIED_UPDATE_KEY/);
  assert.doesNotMatch(read('./appUpdate.js'), /You're on the|on the lat/);
});

test('applied update notice stays 7.5s; regular snackbar default stays 5s', () => {
  const b = bannerFromNative({ ...base, updateId: 'ffffffff-1111-2222-3333-444444444444', lastSeenId: 'old', title: 'Update snackbar stays visible 7.5s' });
  assert.equal(b.ms, 7500);
  assert.equal(UPDATE_NOTICE_MS, 5000);
  const snackbar = readFileSync(new URL('./Snackbar.js', import.meta.url), 'utf8');
  assert.match(snackbar, /durationMs = UPDATE_NOTICE_MS/);
});

test('pending banner is a tap-to-restart action; other banners are not', () => {
  assert.equal(bannerFromNative({ ...base, isUpdatePending: true }).action, 'restart');
  for (const s of [{ isChecking: true }, { isDownloading: true }]) assert.equal(bannerFromNative({ ...base, ...s }).action, undefined);
  assert.equal(bannerFromNative({ ...base, updateId: 'new', lastSeenId: 'old' }).action, undefined);
  assert.doesNotMatch(bannerFromNative({ ...base, isUpdatePending: true }).text, /force.?quit/i);
});

test('Snackbar onPress: tap on release with tiny movement, button role only when pressable, swipe dismiss kept', () => {
  const snack = read('./Snackbar.js');
  assert.match(snack, /top, onPress, action, reserveSpace = false \}\)/);
  assert.match(snack, /if \(barPress && Math\.abs\(dy\) < 8\) barPress\(\)/);
  assert.match(snack, /accessibilityRole=\{barPress \? 'button' : undefined\}/);
  assert.match(snack, /if \(swipeDismisses\(dy\)\) onDismiss\?\.\(\)/);
});

test('restart is tap-only, guarded against double taps, and recovers if reloadAsync rejects', () => {
  const ub = read('./UpdateBanner.js');
  assert.match(ub, /if \(restartLock\.current\) return;/);
  assert.match(ub, /restartLock\.current = true;\s*setRestarting\(true\);/);
  assert.match(ub, /catch \{\s*restartLock\.current = false;\s*setRestarting\(false\);\s*\}/);
  assert.match(ub, /busyLabel: 'Restarting…', busy: restarting/);
  const snack = read('./Snackbar.js');
  // Restart is a real pill button: button role, filled ink pill with paper label, tactile pressed state, disabled while restarting.
  assert.match(snack, /testID=\{`\$\{testID\}-action`\} accessibilityRole="button"/);
  assert.match(snack, /disabled=\{!!action\.busy\} onPress=\{action\.onPress\}/);
  assert.match(snack, /style=\{tap\(s\.action\)\}/);
  assert.match(snack, /action: \{[^}]*backgroundColor: ink/);
  assert.match(snack, /actionText: \{ color: paper/);
  assert.match(snack, /action\.busy \? <ActivityIndicator testID=\{`\$\{testID\}-action-spinner`\}/);
  assert.match(snack, /const barPress = action \? undefined : onPress;/);
});
