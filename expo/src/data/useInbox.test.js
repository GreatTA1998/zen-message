import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { pickInbox, savedPeers, toInbox, toMessage, withKnownPeers } from './useInbox.js';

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

test('group chats: rows key by the group, rows from others carry their speaker, the group edge gets its members', () => {
  assert.equal(toMessage({ id: 'a', from: '42', to: 'G1000', body: 'x', createdAt: 1 }, '07').contactId, 'G1000');
  assert.equal(toMessage({ id: 'a', from: '42', to: 'G1000', body: 'x', createdAt: 1 }, '07').speaker, '42');
  const mine = toMessage({ id: 'b', from: '07', to: 'G1000', body: 'x', createdAt: 2 }, '07');
  assert.equal(mine.contactId, 'G1000');
  assert.equal(mine.direction, 'out');
  assert.equal('speaker' in mine, false);
  assert.equal('speaker' in toMessage({ id: 'c', from: '42', to: '07', body: 'x', createdAt: 3 }, '07'), false, 'DMs have no speaker');
  const inbox = toInbox({
    uid: '07', profile: {}, settings: { mode: 'batched' },
    edges: [{ id: '42', status: 'active' }, { id: 'G1000', status: 'active', notifyAll: true }],
    peers: { 42: { firstName: 'Gus' }, 55: { firstName: 'Mo' }, G1000: { firstName: 'Weekend' } },
    groups: { G1000: ['07', '42', '55'] },
  });
  assert.deepEqual(inbox.contacts.map((c) => [c.id, c.firstName, c.members]), [['42', 'Gus', undefined], ['G1000', 'Weekend', ['07', '42', '55']]]);
  assert.equal(inbox.contacts[1].notifyAll, true);
  assert.equal(inbox.people[55].firstName, 'Mo', 'non-contact members still have names for the speaker row');
});

test('cold start shows the saved inbox until the server answers, then the live one for good', () => {
  const saved = { user: { id: 'u1' }, contacts: [{ id: 'a' }] }, empty = { user: { id: 'u1' }, contacts: [] };
  assert.equal(pickInbox({ uid: 'u1', live: false, inbox: null, saved }), saved);
  assert.equal(pickInbox({ uid: 'u1', live: false, inbox: empty, saved }), saved, 'an offline cache-only inbox never hides the copy');
  assert.equal(pickInbox({ uid: 'u1', live: true, inbox: empty, saved }), empty);
  assert.equal(pickInbox({ uid: 'u2', live: false, inbox: null, saved }), null, 'never another account');
  assert.equal(pickInbox({ uid: null, live: false, inbox: null, saved }), null);
  assert.equal(pickInbox({ uid: 'u1', live: false, inbox: empty, saved: null }), empty);
});

test('an active contact whose profile the server confirmed missing shows as a deleted account', () => {
  const inbox = toInbox({
    uid: '07', profile: {}, settings: { mode: 'batched' },
    edges: [{ id: '14', status: 'active' }, { id: '15' }, { id: '42', status: 'active' }],
    peers: { 42: { firstName: 'Gus' } },
    confirmedPeers: new Set(['14', '15', '42']),
  });
  assert.deepEqual(inbox.contacts.map((c) => [c.id, c.firstName, c.status]), [['14', '', 'deleted'], ['15', '', 'deleted'], ['42', 'Gus', 'active']]);
});

test('missing profiles never mark contacts deleted before the server confirms, for groups, or for pending edges', () => {
  const edges = [
    { id: '14', status: 'active' }, { id: 'G1000', status: 'active' },
    { id: '16', status: 'pending-in' }, { id: '17', status: 'pending-out' },
  ];
  const loading = toInbox({ uid: '07', profile: {}, settings: { mode: 'batched' }, edges, peers: {} });
  assert.deepEqual(loading.contacts.map((c) => c.status), ['active', 'active', 'pending-in', 'pending-out'], 'no confirmation yet (loading or cache only)');
  const partial = toInbox({ uid: '07', profile: {}, settings: { mode: 'batched' }, edges, peers: {}, confirmedPeers: new Set(['42']) });
  assert.deepEqual(partial.contacts.map((c) => c.status), ['active', 'active', 'pending-in', 'pending-out'], 'a newly added id is not confirmed yet');
  const done = toInbox({ uid: '07', profile: {}, settings: { mode: 'batched' }, edges, peers: {}, confirmedPeers: new Set(['14', 'G1000', '16', '17']) });
  assert.deepEqual(done.contacts.map((c) => c.status), ['deleted', 'active', 'pending-in', 'pending-out']);
});

test('usePeerProfiles only confirms ids from server snapshots', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'useInbox.js'), 'utf8');
  const body = src.slice(src.indexOf('function usePeerProfiles'), src.indexOf('export function useInbox'));
  assert.match(body, /includeMetadataChanges: true/);
  assert.match(body, /fromServer = snap\.metadata\?\.fromCache === false/);
  assert.match(body, /if \(fromServer\) setConfirmed/);
});

// Cold start: edges arrive from the server before zenProfiles answers for those ids.
const coldEdges = [{ id: '14', status: 'active' }, { id: '87', status: 'active' }];
const coldSaved = {
  user: { id: '07' },
  contacts: [{ id: '14', firstName: 'Kim', avatar: 'k.png' }, { id: '87', firstName: 'Rae', avatar: null }],
  people: { 14: { firstName: 'Kim', avatar: 'k.png' }, 87: { firstName: 'Rae', avatar: null } },
};
const coldInbox = (peers, confirmedPeers, known) => toInbox({
  uid: '07', profile: {}, settings: { mode: 'batched' }, edges: coldEdges,
  peers: withKnownPeers(peers, confirmedPeers, known), confirmedPeers,
});

test('edges before peer profiles: contacts keep cached names and avatars instead of flashing raw ids', () => {
  const known = savedPeers(coldSaved);
  const waiting = coldInbox({}, new Set(), known);
  assert.deepEqual(waiting.contacts.map((c) => [c.firstName || c.id, c.avatar, c.status]), [['Kim', 'k.png', 'active'], ['Rae', null, 'active']]);
  assert.equal(waiting.people[87].firstName, 'Rae', 'group speakers keep cached names too');
  // Older saved copies without a people map still lend their contact cards.
  const old = coldInbox({}, new Set(), savedPeers({ ...coldSaved, people: undefined }));
  assert.deepEqual(old.contacts.map((c) => c.firstName), ['Kim', 'Rae']);
  // Without the fallback the same moment renders raw ids (the bug).
  assert.deepEqual(coldInbox({}, new Set(), {}).contacts.map((c) => c.firstName || c.id), ['14', '87']);
});

test('once the server answers peer profiles, live names take over and confirmed-missing profiles show deleted', () => {
  const known = savedPeers(coldSaved);
  const live = coldInbox({ 87: { firstName: 'Rae Ann', avatar: 'r.png' } }, new Set(['14', '87']), known);
  assert.deepEqual(live.contacts.map((c) => [c.firstName, c.avatar, c.status]), [['', null, 'deleted'], ['Rae Ann', 'r.png', 'active']]);
  // A cache-only answer that lacks a profile is not a confirmation: the cached name stays.
  const cached = coldInbox({ 87: { firstName: 'Rae' } }, new Set(), known);
  assert.deepEqual(cached.contacts.map((c) => [c.firstName, c.status]), [['Kim', 'active'], ['Rae', 'active']]);
});

test('cold start keeps the saved copy until the server has answered peer profiles, and never caches loading names', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'useInbox.js'), 'utf8');
  const body = src.slice(src.indexOf('export function useInbox'));
  assert.match(body, /!settings\.cached && !edges\.cached && peersSettled\) confirmed\.current = uid/);
  assert.match(body, /if \(live && inbox && peersSettled\) saveCache/);
  assert.match(body, /peers: shownPeers/);
});
