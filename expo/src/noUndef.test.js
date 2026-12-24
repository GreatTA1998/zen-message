import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';

// Deterministic no-undef: a reference to a name that is neither declared in its file nor a runtime global throws ReferenceError on a
// device, and nothing else (Metro, export, unit tests that never render the screen) catches it first. Uses Babel, already in Expo's tree.
const require = createRequire(import.meta.url);
const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const GLOBALS = new Set([...Object.getOwnPropertyNames(globalThis), '__DEV__', 'window', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage', 'requestAnimationFrame', 'cancelAnimationFrame', 'Image', 'FormData', 'Blob', 'File', 'FileReader', 'AbortController', 'require', 'module', 'exports']);

export function undeclared(source) {
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'], errorRecovery: false });
  const found = new Set();
  traverse(ast, { Program(path) { for (const name of Object.keys(path.scope.globals)) if (!GLOBALS.has(name)) found.add(name); } });
  return [...found];
}

test('every identifier in expo/src is declared, imported, or a runtime global', () => {
  const dir = new URL('./', import.meta.url);
  const hits = readdirSync(dir, { recursive: true }).filter((f) => /\.js$/.test(f) && !f.endsWith('.test.js') && !/(^|\/)testing\//.test(f))
    .flatMap((f) => undeclared(readFileSync(new URL(f, dir), 'utf8')).map((name) => f + ': ' + name));
  assert.deepEqual(hits, [], 'undeclared identifiers (would throw ReferenceError at runtime)');
});

test('no-undef flags a missing import and accepts globals, params, and imports', () => {
  assert.deepEqual(undeclared("export const f = (at) => dayPhrase(at.getHours());"), ['dayPhrase']);
  assert.deepEqual(undeclared("import { dayPhrase } from './delivery'; export const f = (at) => <a x={dayPhrase(1)} />; setTimeout(() => console.log(__DEV__, new Map()));"), []);
});
