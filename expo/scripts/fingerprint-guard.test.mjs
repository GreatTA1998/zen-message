import assert from 'node:assert/strict';
import test from 'node:test';
import { decide, declared } from './fingerprint-guard.mjs';

test('matching fingerprint passes; a mismatch needs NATIVE-BUILD and prints the OTA refusal', () => {
  assert.equal(decide('aaa', 'aaa').ok, true);
  const missing = decide('bbb', 'aaa');
  assert.equal(missing.ok, false);
  assert.match(missing.line, /needs new TestFlight build, no OTA/);
  assert.equal(declared('NATIVE-BUILD: manipulator module'), true);
  assert.equal(decide('bbb', 'aaa', 'NATIVE-BUILD: manipulator module').ok, true);
  assert.equal(declared('NATIVE-BUILD:'), false);
});
