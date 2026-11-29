import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationPolicy, starColor } from './notificationPolicy.js';

test('Focus on: zen digests; urgent/notifyAll immediate; star only for override', () => {
  assert.equal(notificationPolicy({ intent: 'anytime', mode: 'batched' }).path, 'digest');
  assert.equal(notificationPolicy({ intent: 'scheduled', mode: 'batched' }).path, 'digest');
  assert.equal(notificationPolicy({ intent: 'realtime', mode: 'batched' }).path, 'immediate');
  assert.equal(notificationPolicy({ intent: 'anytime', mode: 'batched', notifyAll: true }).path, 'immediate');
  assert.equal(notificationPolicy({ intent: 'anytime', mode: 'batched', notifyAll: true }).loud, true);
  assert.equal(notificationPolicy({ intent: 'realtime', mode: 'batched' }).loud, false);
  assert.equal(notificationPolicy({ intent: 'anytime', mode: 'batched' }).starKind, null);
  assert.equal(notificationPolicy({ intent: 'anytime', mode: 'batched', notifyAll: true }).starKind, 'override');
  assert.equal(starColor('override'), '#b3261e');
});

test('Focus off ("notified by any message"): every intent pushes now; yellow open stars; override stays red', () => {
  for (const intent of ['anytime', 'scheduled', 'realtime', 'timely']) {
    const p = notificationPolicy({ intent, mode: 'relaxed' });
    assert.equal(p.path, 'immediate', intent);
    assert.equal(p.push, true, intent);
    assert.equal(p.visible, true, intent);
    assert.equal(p.loud, false, intent);
  }
  const open = notificationPolicy({ intent: 'anytime', mode: 'relaxed' });
  assert.equal(open.starKind, 'open');
  assert.equal(starColor('open'), '#c9a227');
  assert.equal(notificationPolicy({ intent: 'anytime', mode: 'relaxed', notifyAll: true }).starKind, 'override');
  assert.equal(notificationPolicy({ intent: 'realtime', mode: 'relaxed' }).path, 'immediate');
});

test('pending contacts never show a star', () => {
  assert.equal(notificationPolicy({ intent: 'anytime', mode: 'relaxed', pending: true }).starKind, null);
  assert.equal(notificationPolicy({ intent: 'anytime', mode: 'batched', notifyAll: true, pending: true }).starKind, null);
});
