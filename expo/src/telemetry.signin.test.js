import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

test('sign-in stage events emit on mint failure and success (R25)', async () => {
  await mock.module('react-native', {
    namedExports: { NativeModules: {}, Platform: { OS: 'web' } },
  });
  await mock.module('firebase/auth', {
    namedExports: {
      GoogleAuthProvider: class {},
      signInAnonymously: async () => ({}),
      signInWithCredential: async () => ({}),
      signInWithCustomToken: async () => ({}),
      signOut: async () => {},
      onAuthStateChanged: () => () => {},
      connectAuthEmulator: () => {},
      getAuth: () => ({}),
      initializeAuth: () => ({}),
      getReactNativePersistence: () => ({}),
      inMemoryPersistence: {},
    },
  });
  await mock.module('firebase/app', {
    namedExports: { initializeApp: () => ({}), getApps: () => [], getApp: () => ({}) },
  });
  const events = [];
  const track = (name, props) => { events.push({ name, ...props }); };
  const auth = await import(`./data/auth.js?telem=${Date.now()}`);
  await auth.signInWithProvider(
    { idToken: 'tok' },
    {
      hostPostImpl: async () => { throw Object.assign(new Error('host_timeout'), { code: 'host_timeout' }); },
      auth: {},
      track,
    },
  );
  assert.equal(events[0]?.name, 'sign_in.token_mint');
  assert.equal(events[0]?.ok, false);
  events.length = 0;
  await auth.signInWithProvider(
    { idToken: 'tok' },
    { hostPostImpl: async () => ({ customToken: 'ct' }), auth: {}, track },
  );
  assert.equal(events.map((e) => e.name).join(','), 'sign_in.token_mint,sign_in.custom_token');
});
