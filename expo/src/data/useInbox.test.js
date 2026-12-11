import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { toInbox, toMessage } from './useInbox.js';

test('R28: usePeerProfiles must not setReady(false) when edge ids grow', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'useInbox.js'), 'utf8');
  const body = src.slice(src.indexOf('function usePeerProfiles'), src.indexOf('export function useInbox'));
  assert.doesNotMatch(body, /setReady\(false\)/);
  assert.match(body, /setReady\(true\)/);
});

test('toInbox maps profiles, edges and shared messages into the ChatScreen shape', () => {
  const inbox = toInbox({
    uid: '07',
    profile: { firstName: 'Ada', avatar: null },
    settings: { mode: 'relaxed', dayHour: 8, dayMinute: 15, offsetMinutes: -480, onboarded: true },
    edges: [{ id: '42', status: 'active', notifyAll: true, readAt: 9 }],
    peers: { 42: { firstName: 'Gus', avatar: 'a' } },
    messages: [{
      id: 'm1', from: '07', to: '42', body: 'hi', intent: 'realtime', createdAt: 10, receiveBy: null, photo: null, sticker: null,
    }, {
      id: 'm2', from: '42', to: '07', body: 'yo', intent: 'anytime', createdAt: 11, receiveBy: 12, sticker: 'zen-media:media/u/x-s.png',
    }],
  });
  assert.deepEqual(inbox.user, { id: '07', friendCode: '07', firstName: 'Ada', avatar: null, onboarded: true });
  assert.equal(toInbox({ uid: 'PPX', profile: { friendCode: '98' }, settings: { mode: 'batched', dayHour: 19, dayMinute: 0, offsetMinutes: 0, onboarded: true } }).user.friendCode, '98');
  assert.equal(inbox.contacts[0].firstName, 'Gus');
  assert.equal(inbox.contacts[0].notifyAll, true);
  assert.equal(inbox.state.mode, 'relaxed');
  assert.deepEqual(inbox.state.messages[0], {
    id: 'm1', contactId: '42', contactName: 'Gus', body: 'hi', photo: null, sticker: null,
    intent: 'realtime', createdAt: 10, releaseAt: null, direction: 'out', visible: true,
  });
  assert.equal(inbox.state.messages[1].direction, 'in');
  assert.equal(inbox.state.messages[1].releaseAt, 12);
  assert.equal(toMessage({ id: 'x', from: '07', to: 'SZB', body: '', intent: 'anytime', createdAt: 1 }, '07', {}).contactName, 'SZB');
  assert.equal(toInbox({ uid: '07', profile: {}, settings: null }), null);
});
