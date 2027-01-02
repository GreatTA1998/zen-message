import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const expo = fileURLToPath(new URL('../', import.meta.url));
const hex = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])/i;

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.(js|jsx|ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

function colorLiterals(source) {
  const hits = [];
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx', 'typescript'] });
  const check = (node, value) => {
    const match = value.match(hex);
    if (match) hits.push({ line: node.loc.start.line, color: match[0] });
  };
  traverse(ast, {
    StringLiteral({ node }) { check(node, node.value); },
    TemplateElement({ node }) { check(node, node.value.cooked ?? node.value.raw); },
  });
  return hits;
}

test('color hex literals live only in the central theme module', () => {
  const hits = [...files(join(expo, 'src')), join(expo, 'App.js')].flatMap((path) => {
    const file = relative(expo, path);
    if (file === join('src', 'themeTokens.js')) return [];
    return colorLiterals(readFileSync(path, 'utf8')).map((hit) => `${file}:${hit.line} ${hit.color}`);
  });
  assert.deepEqual(hits, [], 'Define colors in src/themeTokens.js and use theme tokens:\n' + hits.join('\n'));
});
