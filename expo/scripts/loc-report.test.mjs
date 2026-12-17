import assert from 'node:assert/strict';
import test from 'node:test';
import { exempt, format, parseNumstat, swallowedCatches, tally, topAdds } from './loc-report.mjs';

test('net LOC counts owned feature code and reports tests separately', () => {
  const t = tally([
    { path: 'expo/src/a.js', add: 10, del: 6 },
    { path: 'package-lock.json', add: 80, del: 0 },
    { path: 'docs/notes.md', add: 4, del: 0 },
    { path: 'docs/partition-test-plan.md', add: 2, del: 0 },
    { path: 'static/app.js', add: 9, del: 0 },
    { path: 'expo/src/a.test.js', add: 10, del: 0 },
  ]);
  assert.equal(format(t), 'Feature +10/-6 (net +4); tests +10/-0');
  const renamed = parseNumstat('4010\t502\tstatic/app/{old.js => new.js}\n2\t5\texpo/src/delivery.js\n');
  assert.equal(renamed[0].path, 'static/app/new.js');
  assert.equal(tally(renamed).feature.net, -3);
});

test('swallowed catch flags empty and silent handlers, not throw or log', () => {
  assert.equal(swallowedCatches('try { x() } catch (e) {}').length, 1);
  assert.equal(swallowedCatches('try { x() } catch (e) { foo(); }').length, 1);
  assert.equal(swallowedCatches('try { x() } catch (e) { throw e; }').length, 0);
  assert.equal(swallowedCatches('try { x() } catch (e) { console.error(e); }').length, 0);
});

test('generated web output is excluded; failure lists top added feature hunks; existing bypasses unchanged', () => {
  assert.equal(tally([{ path: 'static/app/_expo/index-abc.js', add: 900, del: 10 }, { path: '.vercel_build_output/static/a.js', add: 50, del: 0 }]).feature.net, 0);
  const diff = ['+++ b/expo/src/a.js', '@@ -1 +1,2 @@', '@@ -9,0 +10,7 @@', '+++ b/static/app/x.js', '@@ -1 +1,99 @@',
    '+++ b/expo/src/a.test.js', '@@ -1 +1,40 @@', '+++ b/src/lib/b.js', '@@ -3 +3,4 @@', '+++ /dev/null'].join('\n');
  assert.deepEqual(topAdds(diff), ['  expo/src/a.js +9: L10 +7, L1 +2', '  src/lib/b.js +4: L3 +4']);
  assert.ok(exempt([], 'LOC-EXEMPT: kept for now') && exempt(['loc-exempt']) && !exempt([], 'no exemption'));
});
