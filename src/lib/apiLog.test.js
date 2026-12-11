import assert from 'node:assert/strict';
import test from 'node:test';
import { apiLog, requestId } from './apiLog.js';

test('apiLog writes one JSON line with route/status/requestId', () => {
  const lines = [];
  const orig = console.log;
  console.log = (s) => lines.push(s);
  try {
    const rid = requestId();
    assert.match(rid, /^[a-z0-9]+$/);
    apiLog({ route: '/api/auth/token', status: 400, code: 'sign_in_unverified', ms: 12.6, requestId: rid, uid: 'SZB' });
    const row = JSON.parse(lines[0]);
    assert.equal(row.route, '/api/auth/token');
    assert.equal(row.status, 400);
    assert.equal(row.code, 'sign_in_unverified');
    assert.equal(row.ms, 13);
    assert.equal(row.requestId, rid);
    assert.equal(row.uid, 'SZB');
  } finally {
    console.log = orig;
  }
});
