import assert from 'node:assert/strict';
import test from 'node:test';
import {
  displayCode, edgeDoc, edgePath, isLegacyId, isUid, isZenId, messageDoc, normalizeId, profileDoc, profilePath,
  pushDoc, reportDoc, settingsDoc, validEdge, validMessage, validProfile, validSettings, wireIntent,
} from './schema.js';

test('paths and docs normalize the contract shapes', () => {
  assert.equal(profilePath('07'), 'zenProfiles/07');
  assert.equal(edgePath('07', '42'), 'zenUsers/07/contacts/42');
  assert.deepEqual(profileDoc({ firstName: 'Ada Lovelace', avatar: null }), { firstName: 'Ada Lovelace', avatar: null });
  assert.deepEqual(profileDoc({ firstName: 'E', friendCode: '98' }), { firstName: 'E', avatar: null, friendCode: '98' });
  assert.ok(validProfile(profileDoc({ firstName: 'E', friendCode: '98' })));
  assert.equal(validProfile({ firstName: 'E', avatar: null, friendCode: 'AB' }), false);
  assert.deepEqual(settingsDoc({ mode: 'relaxed', dayHour: 8, dayMinute: 30, offsetMinutes: -480, onboarded: true }), {
    mode: 'relaxed', dayHour: 8, dayMinute: 30, offsetMinutes: -480, onboarded: true,
  });
  assert.deepEqual(edgeDoc({ status: 'active', notifyAll: true, readAt: 1 }), { status: 'active', notifyAll: true, readAt: 1 });
  assert.equal(edgeDoc({ status: 'nope' }), null);
  assert.deepEqual(pushDoc('07'), { uid: '07' });
  assert.deepEqual(reportDoc({ reporterId: '07', reportedId: '42', messageId: 'm1' }), {
    reporterId: '07', reportedId: '42', messageId: 'm1',
  });
});

test('messageDoc requires a peer, content, and a zen-media ref (no inline data URI)', () => {
  assert.equal(wireIntent('urgent'), 'realtime');
  assert.equal(wireIntent('receiveBy'), 'scheduled');
  const ok = messageDoc({
    from: '07', to: '42', body: 'hi', intent: 'realtime', createdAt: 10,
    photo: 'zen-media:media/u1/c1-p.jpg',
  });
  assert.deepEqual(ok, {
    from: '07', to: '42', members: ['07', '42'], body: 'hi', photo: 'zen-media:media/u1/c1-p.jpg',
    intent: 'realtime', receiveBy: null, createdAt: 10, routedAt: null,
  });
  assert.equal(messageDoc({ from: '07', to: '42', body: '', intent: 'realtime', photo: 'data:image/png;base64,AA==' }), null);
  assert.equal(messageDoc({ from: '07', to: '07', body: 'x', intent: 'anytime' }), null);
  assert.ok(validMessage(ok));
  assert.ok(validProfile(profileDoc({ firstName: 'A' })));
  assert.ok(validSettings(settingsDoc({})));
  assert.ok(validEdge(edgeDoc({ status: 'pending-out' })));
});

test('isUid accepts numeric Zen IDs at widths 2, 3 and 4, plus legacy letter codes', () => {
  assert.equal(normalizeId(' 07 '), '07');
  for (const id of ['00', '07', '99']) assert.equal(isZenId(id), true, id);
  for (const id of ['000', '042', '100', '999']) assert.equal(isZenId(id), true, id);
  for (const id of ['0000', '0042', '1000', '9999']) assert.equal(isZenId(id), true, id);
  assert.equal(isZenId('0'), false);
  assert.equal(isZenId('7'), false);
  assert.equal(isZenId('A07'), false);
  assert.equal(isLegacyId('SZB'), true);
  assert.equal(isLegacyId('PPX'), true);
  assert.equal(isLegacyId('AB1'), false); // digit 1 and letter I/L are outside the legacy alphabet
  assert.equal(isUid('07'), true);
  assert.equal(isUid('042'), true);
  assert.equal(isUid('0042'), true);
  assert.equal(isUid('SZB'), true);
  assert.equal(isUid('1'), false);
  assert.equal(isUid('ILI'), false); // I and L are not in the legacy alphabet
  assert.ok(messageDoc({ from: '042', to: '1000', body: 'wide', intent: 'anytime', createdAt: 1 }));
  assert.ok(messageDoc({ from: 'SZB', to: '07', body: 'legacy', intent: 'anytime', createdAt: 1 }));
  assert.equal(messageDoc({ from: '7', to: '07', body: 'x', intent: 'anytime', createdAt: 1 }), null);
  assert.equal(displayCode('PPX', { friendCode: '98' }), '98');
  assert.equal(displayCode('PPX', {}), 'PPX');
  assert.equal(displayCode('07', {}), '07');
});
