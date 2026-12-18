import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const telem = read('./telemetry.js');
const appJson = read('../app.json');

test('crashlytics.js removed; telemetry is the single module (R25)', () => {
  assert.equal(existsSync(fileURLToPath(new URL('./crashlytics.js', import.meta.url))), false);
  assert.match(telem, /!NativeModules\.RNFBAppModule/);
  assert.match(telem, /!getApps\(\)\?\.length/);
  assert.match(telem, /setAttribute\('app_version'/);
  assert.match(read('../App.js'), /installRelease\(/);
    assert.match(read('./data/auth.js'), /sign_in\.token_mint/);
  assert.match(read('./boot.js'), /from '\.\/telemetry'/);
  assert.match(read('./BugReportSheet.js'), /copy-diagnostics/);
  assert.match(appJson, /@react-native-firebase\/crashlytics/);
  assert.match(appJson, /"policy": "fingerprint"/);
  assert.match(read('../.fingerprintignore'), /^src\/googleOAuth\.js$/m);
  assert.match(read('../fingerprint.config.js'), /packageJson:scripts/);
  assert.match(telem, /getApps\(\)/);
  assert.match(read('../app.config.js'), /usePrecompiledModules:\s*false/);
  assert.match(read('../firebase.json'), /crashlytics_auto_collection_enabled":\s*true/);
});

test('thrown error reaches Crashlytics reporter (R25)', async () => {
  await mock.module('react-native', {
    namedExports: { NativeModules: {}, Platform: { OS: 'web' } },
  });
  const mod = await import(`./telemetry.js?err=${Date.now()}`);
  mod._resetForTests();
  let recorded = null;
  mod._setNativeForTests({
    recordError: (e, name) => { recorded = { message: e.message, name }; },
    setAttribute: () => {},
    setUserId: () => {},
    log: () => {},
  });
  mod.installRelease({
    app: '1.0.0', build: '17', updateId: 'abcd1234', channel: 'production',
    label: '1.0.0 (17) · abcd1234',
  });
  assert.equal(
    mod.withDiag('Could not finish sign-in (host_timeout).'),
    'Could not finish sign-in (host_timeout) · 1.0.0 (17) · abcd1234.',
  );
  assert.doesNotThrow(() => mod.recordCrashError(Object.assign(new Error('boom'), { code: 'test_boom' }), 'Unit'));
  assert.deepEqual(recorded, { message: 'boom', name: 'Unit' });
  assert.match(mod.diagnosticsText(), /test_boom/);
});
