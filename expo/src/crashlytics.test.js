import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { readFileSync } from 'node:fs';

const crash = readFileSync(new URL('./crashlytics.js', import.meta.url), 'utf8');
const boot = readFileSync(new URL('./boot.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');
const settings = readFileSync(new URL('./ChatSettings.js', import.meta.url), 'utf8');
const appJson = readFileSync(new URL('../app.json', import.meta.url), 'utf8');
const plist = readFileSync(new URL('../GoogleService-Info.plist', import.meta.url), 'utf8');

test('crashlytics native() requires RNFBAppModule and apps.length before crashlytics()', () => {
  assert.match(crash, /Platform\.OS === 'web'/);
  assert.match(crash, /!NativeModules\.RNFBAppModule/);
  assert.match(crash, /require\('@react-native-firebase\/app'\)/);
  assert.match(crash, /!apps\?\.length/);
  assert.match(crash, /require\('@react-native-firebase\/crashlytics'\)/);
  assert.equal(crash.indexOf('!NativeModules.RNFBAppModule') < crash.indexOf("require('@react-native-firebase/app')"), true);
  assert.equal(crash.indexOf("require('@react-native-firebase/app')") < crash.indexOf("require('@react-native-firebase/crashlytics')"), true);
  assert.doesNotMatch(crash, /from '@react-native-firebase/);
  assert.match(crash, /c\.setUserId\(String\(id\)\)/);
  assert.match(crash, /c\.recordError\(/);
  assert.match(crash, /c\.crash\(\)/);
  assert.doesNotMatch(crash, /setUserId\([^)]*email|setUserId\([^)]*nickname|setAttribute\(/);
});

test('ErrorBoundary records non-fatal; App sets opaque user id; crash test is gated', () => {
  assert.match(boot, /componentDidCatch\(error\) \{ recordCrashError\(error\); \}/);
  assert.match(app, /setCrashUserId\(user\?\.id \|\| inbox\?\.user\?\.id \|\| null\)/);
  assert.match(settings, /EXPO_PUBLIC_CRASH_TEST === '1'/);
  assert.match(settings, /onLongPress=\{crashTestEnabled/);
});

test('native Crashlytics via config plugins; GoogleService files; configure plugin; runtimeVersion unchanged', () => {
  assert.match(appJson, /@react-native-firebase\/app/);
  assert.match(appJson, /@react-native-firebase\/crashlytics/);
  assert.match(appJson, /\.\/plugins\/withFirebaseConfigure/);
  assert.match(appJson, /googleServicesFile": "\.\/GoogleService-Info\.plist"/);
  assert.match(appJson, /"policy": "appVersion"/);
  assert.match(appJson, /"version": "1\.0\.0"/);
  assert.match(plist, /com\.greatta1998\.zenmessage/);
  assert.match(plist, /project-z-e00fd/);
  assert.match(plist, /1:37588438028:ios:/);
});

test('unconfigured or missing DEFAULT Firebase app is a no-op', async () => {
  let crashlyticsCalled = false;
  let apps = [];
  await mock.module('react-native', {
    namedExports: { Platform: { OS: 'ios' }, NativeModules: { RNFBAppModule: {} } },
  });
  await mock.module('@react-native-firebase/app', {
    namedExports: {
      get apps() { return apps; },
    },
  });
  await mock.module('@react-native-firebase/crashlytics', {
    defaultExport: () => {
      crashlyticsCalled = true;
      throw new Error("No Firebase App '[DEFAULT]' has been created");
    },
  });

  const empty = await import(`./crashlytics.js?empty=${Date.now()}`);
  assert.doesNotThrow(() => empty.setCrashUserId('SZB'));
  assert.doesNotThrow(() => empty.recordCrashError(new Error('x')));
  assert.equal(crashlyticsCalled, false);

  apps = [{}];
  const claimed = await import(`./crashlytics.js?claimed=${Date.now()}`);
  assert.doesNotThrow(() => claimed.setCrashUserId('SZB'));
  assert.doesNotThrow(() => claimed.recordCrashError(new Error('boom')));
});
