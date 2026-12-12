import assert from 'node:assert/strict';
import test from 'node:test';
import { format, parseNumstat, swallowedCatches, tally } from './loc-report.mjs';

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
