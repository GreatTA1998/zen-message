import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isLegacyId, isUid, isZenId, messageDoc, normalizeId, wireIntent,
} from './schema.js';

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
  assert.equal(messageDoc({ from: '07', to: '42', body: 'r', intent: 'anytime', createdAt: 1, parentId: 'local-1-a' }).parentId, 'local-1-a');
  assert.equal('parentId' in messageDoc({ from: '07', to: '42', body: 'r', intent: 'anytime', createdAt: 1, parentId: '' }), false);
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
});

test('messageDoc: a group "to" carries its member snapshot (sender in it, 2..12 real ids)', () => {
  const g = messageDoc({ from: '07', to: 'g1000', members: ['07', '42', '42', '55'], body: 'hi', intent: 'anytime', createdAt: 1 });
  assert.equal(g.to, 'G1000');
  assert.deepEqual(g.members, ['07', '42', '55']);
  assert.equal(messageDoc({ from: '07', to: 'G1000', members: ['42', '55'], body: 'x', intent: 'anytime' }), null, 'sender must be a member');
  assert.equal(messageDoc({ from: '07', to: 'G1000', members: ['07'], body: 'x', intent: 'anytime' }), null, 'needs someone to talk to');
  assert.equal(messageDoc({ from: '07', to: 'G1000', body: 'x', intent: 'anytime' }), null, 'no snapshot, no send');
  assert.equal(messageDoc({ from: '07', to: 'G1000', members: ['07', ...Array.from({ length: 12 }, (_, i) => String(100 + i))], body: 'x', intent: 'anytime' }), null, 'cap 12');
  assert.deepEqual(messageDoc({ from: '07', to: '42', body: 'x', intent: 'anytime' }).members, ['07', '42'], 'DMs unchanged');
});

test('stickerDoc, stickerDocId, and isReactionValue validate stickers and reactions', async () => {
  const { isReactionValue, stickerDoc, stickerDocId } = await import('./schema.js');
  const ref = 'zen-media:media/07/abc-s.png';
  assert.equal(stickerDocId(ref), 'media_07_abc-s.png');
  assert.equal(stickerDocId('data:image/png;base64,AA=='), null);
  assert.deepEqual(stickerDoc({ ref, createdAt: 123 }), { ref, createdAt: 123 });
  assert.equal(stickerDoc({ ref: 'bad' }), null);
  assert.equal(isReactionValue('❤️'), true);
  assert.equal(isReactionValue(ref), true);
  assert.equal(isReactionValue('zen-media:bad'), false);
  assert.equal(isReactionValue(''), false);
});
