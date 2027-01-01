import test from 'node:test';
import assert from 'node:assert/strict';
import { collectFromApi, historyDoc } from './record-app-update.mjs';

const update = (group, platform, createdAt, extra = {}) => ({
  id: 'ID-' + group + '-' + platform, group, platform, createdAt,
  message: 'Published update', runtime: { version: 'runtime' },
  branch: { name: 'production' }, gitCommitHash: 'commit',
  isRollBackToEmbedded: false, ...extra,
});

test('sync collects every page and normalizes EAS metadata', async () => {
  const recent = '2027-01-01T16:00:00.000Z';
  const first = Array.from({ length: 50 }, (_, i) => [update('g' + i, 'ios', recent)]);
  first[0].push(update('g0', 'android', recent));
  const offsets = [];
  const docs = await collectFromApi({
    branch: 'production',
    since: +new Date('2027-01-01T00:00:00Z'),
    query: async (branch, offset) => {
      offsets.push(offset);
      assert.equal(branch, 'production');
      if (offset === 0) return first;
      return [
        [update('last', 'android', recent, { isRollBackToEmbedded: true, manifestFragment: JSON.stringify({ extra: { expoClient: { extra: { updateTitle: 'Rollback' } } } }) })],
        [update('old', 'ios', '2026-12-01T00:00:00Z')],
      ];
    },
  });
  assert.deepEqual(offsets, [0, 50]);
  assert.equal(docs.length, 51);
  assert.deepEqual(docs[0], {
    groupId: 'g0', message: 'Published update', runtimeVersion: 'runtime', branch: 'production',
    platforms: ['android', 'ios'], updateIds: { ios: 'id-g0-ios', android: 'id-g0-android' },
    gitCommit: 'commit', createdAt: recent, rollBackToEmbedded: false,
  });
  assert.equal(docs[50].message, 'Rollback');
  assert.equal(docs[50].rollBackToEmbedded, true);
});

test('published EAS CLI output still converts to a history document', () => {
  const doc = historyDoc([{
    id: 'ABC', group: 'g', platform: 'ios', createdAt: '2027-01-01T16:00:00Z',
    message: 'Hello', runtimeVersion: 'rt', branch: 'production',
  }]);
  assert.equal(doc.message, 'Hello');
  assert.equal(doc.runtimeVersion, 'rt');
  assert.deepEqual(doc.updateIds, { ios: 'abc' });
});
