import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { readFileSync } from 'node:fs';

const telem = readFileSync(new URL('./telemetry.js', import.meta.url), 'utf8');
const crash = readFileSync(new URL('./crashlytics.js', import.meta.url), 'utf8');
const boot = readFileSync(new URL('./boot.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');
const settings = readFileSync(new URL('./ChatSettings.js', import.meta.url), 'utf8');
const appJson = readFileSync(new URL('../app.json', import.meta.url), 'utf8');
const plist = readFileSync(new URL('../GoogleService-Info.plist', import.meta.url), 'utf8');

test('crashlytics re-exports telemetry; native() gates on RNFB + apps.length', () => {
  assert.match(crash, /from '\.\/telemetry\.js'/);
  assert.match(telem, /Platform\.OS === 'web'/);
  assert.match(telem, /!NativeModules\.RNFBAppModule/);
  assert.match(telem, /require\('@react-native-firebase\/app'\)/);
  assert.match(telem, /!apps\?\.length/);
  assert.match(telem, /require\('@react-native-firebase\/crashlytics'\)/);
  assert.equal(telem.indexOf('!NativeModules.RNFBAppModule') < telem.indexOf("require('@react-native-firebase/app')"), true);
  assert.doesNotMatch(telem, /from '@react-native-firebase/);
  assert.match(telem, /c\.setUserId\(/);
  assert.match(telem, /c\.recordError\(/);
  assert.match(telem, /c\.crash\(\)/);
  assert.match(telem, /setAttribute\?\.\('app_version'/);
  assert.match(telem, /update_id/);
});

test('ErrorBoundary records non-fatal; App sets opaque user id; crash test is gated', () => {
  assert.match(boot, /componentDidCatch\(error\) \{ recordCrashError\(error\); \}/);
  assert.match(app, /setCrashUserId\(uid \|\| null\)/);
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

  const empty = await import(`./telemetry.js?empty=${Date.now()}`);
  empty._resetForTests();
  assert.doesNotThrow(() => empty.setCrashUserId('SZB'));
  assert.doesNotThrow(() => empty.recordCrashError(new Error('x')));
  assert.equal(crashlyticsCalled, false);

  apps = [{}];
  const claimed = await import(`./telemetry.js?claimed=${Date.now()}`);
  claimed._resetForTests();
  assert.doesNotThrow(() => claimed.setCrashUserId('SZB'));
  assert.doesNotThrow(() => claimed.recordCrashError(new Error('boom')));
});
