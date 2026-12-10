import assert from 'node:assert/strict';
import test from 'node:test';
import { adminApp } from './admin.js';

test('adminApp refuses to start without FIREBASE_SERVICE_ACCOUNT', () => {
  assert.throws(() => adminApp(''), (e) => e.code === 'admin_unconfigured');
  assert.throws(() => adminApp(undefined), (e) => e.code === 'admin_unconfigured');
});
