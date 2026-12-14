import assert from 'node:assert/strict';
import test from 'node:test';
import { nextSignInPhase } from './signInPhase.js';

const run = (events) => events.reduce((phases, e) => [...phases, nextSignInPhase(phases.at(-1), e)], ['idle']);

test('sign-in phases: idle -> awaiting provider -> signing in -> done', () => {
  assert.deepEqual(run(['press', 'credential', 'settled']), ['idle', 'awaiting', 'signing', 'idle']);
});

test('cancel or error while the provider is open returns to idle without passing through signing in', () => {
  assert.deepEqual(run(['press', 'settled']), ['idle', 'awaiting', 'idle']);
});

test('a second tap while busy is ignored, and stray events do not start signing in', () => {
  assert.equal(nextSignInPhase('awaiting', 'press'), 'awaiting');
  assert.equal(nextSignInPhase('signing', 'press'), 'signing');
  assert.equal(nextSignInPhase('idle', 'credential'), 'idle');
  assert.equal(nextSignInPhase('idle', 'unknown'), 'idle');
});
