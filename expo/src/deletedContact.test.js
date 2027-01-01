import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { toInbox } from './data/useInbox.js';

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('a deleted contact stays on the strip with the name kept on its edge', () => {
  const inbox = toInbox({
    uid: '07', profile: {}, settings: { mode: 'batched' },
    edges: [{ id: '14', status: 'deleted', firstName: 'Kai' }, { id: '15', status: 'deleted' }, { id: '42', status: 'active' }],
    peers: { 42: { firstName: 'Gus' } },
  });
  assert.deepEqual(inbox.contacts.map((c) => [c.id, c.firstName, c.status]), [['14', 'Kai', 'deleted'], ['15', '', 'deleted'], ['42', 'Gus', 'active']]);
});

test('a deleted contact shows the pending-style card with Remove chat, no thread and no composer', () => {
  const screen = src('./ChatScreen.js');
  assert.match(screen, /contactDeleted = contact\?\.status === 'deleted'/);
  assert.match(screen, /panel === 'chat' && contactDeleted \? <View testID="thread-deleted" style=\{\[styles\.pendingMain/);
  assert.match(screen, /deleted their account\./);
  assert.match(screen, /This account was deleted\./);
  assert.match(screen, /testID="remove-chat"[\s\S]*removeChat\(id\)\.then\(\(\) => syncPickedAfterRemoval\(id\)\)/);
  assert.match(screen, />Remove chat<\/Text>/);
  assert.match(screen, /contact && !contactPendingOut && !contactDeleted \? \(\s*(?:<View[^>]*>\s*)?<FlatList/);
  // composerOn requires contactActive, which a deleted contact never is.
  assert.match(screen, /composerOn = panel === 'chat' && !contactPendingOut && contactActive/);
});

test('Remove chat deletes only my own edge; opening a deleted chat never rewrites the edge', () => {
  const actions = src('./data/actions.js');
  const remove = actions.slice(actions.indexOf('export async function removeChat'), actions.indexOf('export async function declineRequest'));
  assert.match(remove, /deleteDoc\(contactRef\(db\(\), me, them\)\)/);
  assert.equal((remove.match(/deleteDoc/g) || []).length, 1);
  const open = actions.slice(actions.indexOf('export async function openThread'), actions.indexOf('export async function setNotifyAll'));
  assert.match(open, /edge\.data\(\)\.status === 'deleted'\) return/);
});
