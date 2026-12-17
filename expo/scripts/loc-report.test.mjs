import assert from 'node:assert/strict';
import test from 'node:test';
import { approvedByBot, bucket, countTokens, format, jsTokens, tally, topAdds, words } from './loc-report.mjs';

test('token count ignores whitespace, newlines and comments, so squeezing lines changes nothing', () => {
  const multi = `// lead\nconst deadline = cond && ok\n  ? releaseAt\n  : fallback;\n/* block\n   comment */\nconst t = \`a \${x + 1} b\`;\n`;
  const one = 'const deadline = cond && ok ? releaseAt : fallback; const t = `a \${x + 1} b`;';
  assert.equal(jsTokens(multi), jsTokens(one));
  assert.equal(jsTokens('a / b; r = /x\\/y/g;'), 8);
  assert.equal(jsTokens('#!/usr/bin/env node\nx;'), 2);
  assert.equal(jsTokens("const s = 'http://x'; // c\n"), 5);
  assert.equal(words('a  b\n\n c '), 3);
  assert.equal(countTokens('firestore.rules', 'a b\nc'), 3);
});

test('buckets: tests separate, generated static/ skipped, net tokens summed per bucket', () => {
  assert.equal(bucket('expo/src/a.test.js'), 'test');
  assert.equal(bucket('static/app/_expo/index-abc.js'), 'skip');
  assert.equal(bucket('package-lock.json'), 'skip');
  const t = tally([
    { path: 'expo/src/a.js', base: 100, head: 90 },
    { path: 'expo/src/b.js', base: 10, head: 25 },
    { path: 'static/app/x.js', base: 0, head: 900 },
    { path: 'expo/src/a.test.js', base: 5, head: 9 },
  ]);
  assert.equal(format(t), 'Feature tokens 110 -> 115 (net +5); tests 5 -> 9 (net +4)');
  assert.deepEqual(topAdds(t), ['  expo/src/b.js +15 tokens (10 -> 25)']);
});

test('only a cursor[bot] APPROVED review on the head SHA exempts', () => {
  const sha = 'a'.repeat(40);
  const r = (login, state, commit_id) => ({ user: { login }, state, commit_id });
  assert.equal(approvedByBot([r('cursor[bot]', 'APPROVED', sha)], sha), true);
  assert.equal(approvedByBot([r('cursor[bot]', 'COMMENTED', sha), r('GreatTA1998', 'APPROVED', sha), r('cursor[bot]', 'APPROVED', 'b'.repeat(40))], sha), false);
});
