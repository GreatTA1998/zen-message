import assert from 'node:assert/strict';
import test from 'node:test';
import { expoPushEndpoint } from './expoPush.js';

test('the browser posts pushes to this site and the phone posts them to Expo', () => {
  const previousDocument = globalThis.document;
  const previousLocation = globalThis.location;
  try {
    assert.equal(expoPushEndpoint(), 'https://exp.host/--/api/v2/push/send');
    globalThis.document = {};
    globalThis.location = { origin: 'https://zen-messenger.vercel.app' };
    assert.equal(expoPushEndpoint(), 'https://zen-messenger.vercel.app/api/push');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousLocation === undefined) delete globalThis.location;
    else globalThis.location = previousLocation;
  }
});
