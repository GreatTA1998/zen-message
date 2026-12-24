import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
/** Explicit `firebase.js` bypasses Metro/Expo `firebase.native.js` → dual Auth/Firestore instances. */
const BAD = /from\s+['"][^'"]*firebase\.js['"]|require\(\s*['"][^'"]*firebase\.js['"]\s*\)/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'ios' || name === 'android' || name === 'dist') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(js|ts|tsx|mjs)$/.test(name) && !name.endsWith('.test.js')) out.push(p);
  }
  return out;
}

test('R17: no app import of firebase.js with explicit .js (use extensionless ./firebase)', () => {
  const hits = [];
  for (const file of walk(ROOT)) {
    const src = readFileSync(file, 'utf8');
    if (!BAD.test(src)) continue;
    hits.push(relative(ROOT, file));
  }
  assert.deepEqual(hits, [], `explicit firebase.js imports break .native.js resolution:\n${hits.join('\n')}`);
});
