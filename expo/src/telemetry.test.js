import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('wiring: release install, sign-in stages, diagnostics copy (R25)', () => {
  assert.match(read('../App.js'), /installRelease\(\)/);
  assert.match(read('../App.js'), /sign_in\.provider_sheet/);
  assert.match(read('../App.js'), /sign_in\.first_snapshot/);
  assert.match(read('./data/auth.js'), /sign_in\.token_mint/);
  assert.match(read('./data/auth.js'), /sign_in\.custom_token/);
  assert.match(read('./ChatSettings.js'), /copy-diagnostics/);
  assert.match(read('./ChatSettings.js'), /diagnosticsText/);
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
  mod.installRelease({ app: '1.0.0', build: '17', updateId: 'abcd1234-x', channel: 'production' });
  const boom = Object.assign(new Error('boom'), { code: 'test_boom' });
  assert.doesNotThrow(() => mod.recordError(boom, 'Unit'));
  assert.deepEqual(recorded, { message: 'boom', name: 'Unit' });
  const last = mod._ringForTests().at(-1);
  assert.equal(last.name, 'error.Unit');
  assert.equal(last.code, 'test_boom');
  assert.equal(last.release.build, '17');
  assert.match(mod.diagnosticsText(), /test_boom/);
});
