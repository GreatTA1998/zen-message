import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

test('without RNFBAppModule, setCrashUserId does not load RNFB', async () => {
  let rnfbLoaded = false;
  await mock.module('react-native', {
    namedExports: { Platform: { OS: 'ios' }, NativeModules: {} },
  });
  await mock.module('@react-native-firebase/app', {
    namedExports: {
      get apps() { rnfbLoaded = true; return []; },
    },
  });
  await mock.module('@react-native-firebase/crashlytics', {
    defaultExport: () => { rnfbLoaded = true; throw new Error('should not load'); },
  });
  const { setCrashUserId, recordCrashError } = await import(`./crashlytics.js?noguard=${Date.now()}`);
  assert.doesNotThrow(() => setCrashUserId('SZB'));
  assert.doesNotThrow(() => recordCrashError(new Error('x')));
  assert.equal(rnfbLoaded, false);
});
