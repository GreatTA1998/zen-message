import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveDelivery, starColor, starKind } from './policy.js';

const decide = (intent, mode, override) => effectiveDelivery({ intent, mode, override: override ? 'all' : 'default' });

test('Focus on: zen digests; urgent/override immediate; star only for override', () => {
  assert.equal(decide('anytime', 'batched').path, 'digest');
  assert.equal(decide('scheduled', 'batched').path, 'digest');
  assert.equal(decide('realtime', 'batched').path, 'immediate');
  assert.equal(decide('anytime', 'batched', true).path, 'immediate');
  assert.equal(decide('anytime', 'batched', true).loud, true);
  assert.equal(decide('realtime', 'batched').loud, false);
  assert.equal(starKind({ mode: 'batched' }), null);
  assert.equal(starKind({ mode: 'batched', override: true }), 'override');
  assert.equal(starColor('override'), '#b3261e');
});

test('Focus off ("notified by any message"): every intent pushes now; yellow open stars; override stays red', () => {
  for (const intent of ['anytime', 'scheduled', 'realtime', 'timely']) {
    const p = decide(intent, 'relaxed');
    assert.equal(p.path, 'immediate', intent);
    assert.equal(p.loud, false, intent);
  }
  assert.equal(starKind({ mode: 'relaxed' }), 'open');
  assert.equal(starColor('open'), '#c9a227');
  assert.equal(starKind({ mode: 'relaxed', override: true }), 'override');
});

test('pending contacts never show a star', () => {
  assert.equal(starKind({ mode: 'relaxed', pending: true }), null);
  assert.equal(starKind({ mode: 'batched', override: true, pending: true }), null);
});
