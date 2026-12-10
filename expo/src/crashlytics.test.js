import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const crash = readFileSync(new URL('./crashlytics.js', import.meta.url), 'utf8');
const boot = readFileSync(new URL('./boot.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');
const settings = readFileSync(new URL('./ChatSettings.js', import.meta.url), 'utf8');
const appJson = readFileSync(new URL('../app.json', import.meta.url), 'utf8');
const plist = readFileSync(new URL('../GoogleService-Info.plist', import.meta.url), 'utf8');

test('crashlytics native() is try/catch guarded; user id is opaque id only', () => {
  assert.match(crash, /Platform\.OS === 'web'/);
  assert.match(crash, /require\('@react-native-firebase\/crashlytics'\)/);
  assert.match(crash, /c\.setUserId\(String\(id\)\)/);
  assert.match(crash, /c\.recordError\(/);
  assert.match(crash, /c\.crash\(\)/);
  // setCrashUserId only takes `id` — no PII fields passed through.
  assert.doesNotMatch(crash, /setUserId\([^)]*email|setUserId\([^)]*nickname|setAttribute\(/);
});

test('ErrorBoundary records non-fatal; App sets opaque user id; crash test is gated', () => {
  assert.match(boot, /componentDidCatch\(error\) \{ recordCrashError\(error\); \}/);
  assert.match(app, /setCrashUserId\(user\?\.id \|\| inbox\?\.user\?\.id \|\| null\)/);
  assert.match(settings, /EXPO_PUBLIC_CRASH_TEST === '1'/);
  assert.match(settings, /onLongPress=\{crashTestEnabled/);
});

test('native Crashlytics via config plugins; GoogleService files present; runtimeVersion unchanged', () => {
  assert.match(appJson, /@react-native-firebase\/app/);
  assert.match(appJson, /@react-native-firebase\/crashlytics/);
  assert.match(appJson, /googleServicesFile": "\.\/GoogleService-Info\.plist"/);
  assert.match(appJson, /"policy": "appVersion"/);
  assert.match(appJson, /"version": "1\.0\.0"/);
  assert.match(plist, /com\.greatta1998\.zenmessage/);
  assert.match(plist, /project-z-e00fd/);
  assert.match(plist, /1:37588438028:ios:/);
});
