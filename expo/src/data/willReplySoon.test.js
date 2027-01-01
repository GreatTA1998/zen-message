import assert from 'node:assert/strict';
import test from 'node:test';
import { MARK_WILL_REPLY_SOON, lastOwnMessageId, willReplySoonDocId, willReplySoonFrom, willReplySoonText } from './willReplySoon.js';

const ts = (n) => ({ toMillis: () => n });

test('shared doc id: DM pair sorted either way, group by its id', () => {
  assert.equal(willReplySoonDocId('42', '07'), '07_42');
  assert.equal(willReplySoonDocId('07', '42'), '07_42');
  assert.equal(willReplySoonDocId('07', 'g1000'), 'G1000');
  assert.equal(willReplySoonDocId('07', '07'), null);
  assert.equal(MARK_WILL_REPLY_SOON, 'Mark as "Will reply soon"');
});

test('the other person\'s signal shows until they write again; mine never shows to me', () => {
  const messages = [
    { id: 'a', from: '07', direction: 'out', createdAt: 100 },
    { id: 'b', from: '42', direction: 'in', createdAt: 300 },
  ];
  assert.deepEqual(willReplySoonFrom({ '42': ts(200), '07': ts(200) }, { me: '07', chat: '42', messages: messages.slice(0, 1) }), [{ id: '42', at: 200 }]);
  assert.deepEqual(willReplySoonFrom({ '42': ts(200) }, { me: '07', chat: '42', messages }), [], 'their later reply hides it');
  assert.deepEqual(willReplySoonFrom({ '42': ts(200) }, { me: '07', chat: '55', messages: [] }), [], 'a third person is ignored in a DM');
  assert.deepEqual(willReplySoonFrom(undefined, { me: '07', chat: '42' }), []);
});

test('group: each member who marked shows, names prefixed', () => {
  const from = willReplySoonFrom({ '42': ts(500), '55': ts(400), '07': ts(450) }, { me: '07', chat: 'G1000', messages: [{ id: 'x', from: '55', createdAt: 450 }] });
  assert.deepEqual(from, [{ id: '42', at: 500 }]);
  assert.equal(willReplySoonText(from, { group: true, nameOf: (id) => ({ '42': 'Ann' })[id] }), 'Ann · Will reply soon');
  assert.equal(willReplySoonText([{ id: '42' }], {}), 'Will reply soon');
});

test('line goes under my latest message, including one still queued', () => {
  assert.equal(lastOwnMessageId([
    { id: 'a', direction: 'out', createdAt: 100 },
    { id: 'b', direction: 'in', createdAt: 400 },
    { id: 'c', direction: 'out', createdAt: 300, _out: true },
  ]), 'c');
  assert.equal(lastOwnMessageId([{ id: 'b', direction: 'in', createdAt: 1 }]), null);
});

test('menu offers Mark as "Will reply soon" until marked, then Remove "Will reply soon", and a tap sets the opposite state', async () => {
  const { replySoonAction, applyReplyLaterOverrides, settleReplyLaterOverrides } = await import('./willReplySoon.js');
  const unmarked = replySoonAction(undefined);
  assert.equal(unmarked.label, 'Mark as "Will reply soon"');
  assert.equal(unmarked.icon, 'clock');
  assert.equal(unmarked.next, true);
  const marked = replySoonAction(true);
  assert.equal(marked.label, 'Remove "Will reply soon"');
  assert.equal(marked.icon, 'x-circle');
  assert.equal(marked.next, false);
  assert.equal(replySoonAction(false).label, 'Mark as "Will reply soon"');

  // A tap shows at once on top of a stale inbox copy, in both directions.
  const stale = [{ id: '73', replyLater: true }, { id: '02' }];
  assert.equal(applyReplyLaterOverrides(stale, { '73': false })[0].replyLater, undefined);
  assert.equal(applyReplyLaterOverrides(stale, { '02': true })[1].replyLater, true);
  assert.equal(applyReplyLaterOverrides(stale, {}), stale);
  // Overrides drop once the inbox copy agrees, and stay while it disagrees.
  assert.deepEqual(settleReplyLaterOverrides({ '73': false }, [{ id: '73', replyLater: false }]), {});
  assert.deepEqual(settleReplyLaterOverrides({ '73': false }, stale), { '73': false });
  assert.deepEqual(settleReplyLaterOverrides({ '02': true }, [{ id: '02', replyLater: true }]), {});
});
