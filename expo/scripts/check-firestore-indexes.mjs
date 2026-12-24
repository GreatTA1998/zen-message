#!/usr/bin/env node
/**
 * R20: every composite Firestore query shape in expo/src must be covered by
 * ../firestore.indexes.json. Emulators invent indexes; production does not.
 *
 * limitToLast reverses the orderBy direction the composite index must provide.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = join(ROOT, '..');
const INDEXES = join(REPO, 'firestore.indexes.json');
const SRC = join(ROOT, 'src');

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(js|jsx|ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
};

const COLLECTION = /collection\(\s*\w+\s*,\s*(?:MESSAGE|['"]zenMessages['"])/;
function queryBlocks(text) {
  const blocks = [];
  let from = 0;
  while (from < text.length) {
    const start = text.indexOf('query(', from);
    if (start < 0) break;
    let depth = 0, i = start + 5;
    for (; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') { depth--; if (depth === 0) break; }
    }
    blocks.push(text.slice(start, i + 1));
    from = i + 1;
  }
  return blocks;
}

function neededFromSource(text) {
  const needs = [];
  if (!COLLECTION.test(text)) return needs;
  COLLECTION.lastIndex = 0;
  for (const block of queryBlocks(text)) {
    if (!/collection\(\s*\w+\s*,\s*(?:MESSAGE|['"]zenMessages['"])/.test(block)) continue;
    const arrayField = /where\(\s*['"](\w+)['"]\s*,\s*['"]array-contains['"]/.exec(block)?.[1];
    const order = /orderBy\(\s*['"](\w+)['"](?:\s*,\s*['"](asc|desc)['"])?\s*\)/.exec(block);
    const limitKind = /(limitToLast|limit)\s*\(/.exec(block)?.[1];
    if (!arrayField || !order || !limitKind) continue;
    const orderDesc = order[2] === 'desc';
    const reverse = limitKind === 'limitToLast';
    const filters = [...block.matchAll(/where\(\s*['"](\w+)['"]\s*,\s*['"](?:==|in)['"]/g)].map((m) => m[1]);
    needs.push({
      collectionGroup: 'zenMessages',
      fields: [
        { fieldPath: arrayField, arrayConfig: 'CONTAINS' },
        ...filters.map((fieldPath) => ({ fieldPath, order: 'ASCENDING' })),
        { fieldPath: order[1], order: (orderDesc !== reverse) ? 'DESCENDING' : 'ASCENDING' },
      ],
    });
  }
  return needs;
}

function indexKey(idx) {
  return `${idx.collectionGroup}|${idx.fields.map((f) => `${f.fieldPath}:${f.arrayConfig || f.order}`).join(',')}`;
}

function covers(declared, need) {
  return declared.some((d) => {
    if (d.collectionGroup !== need.collectionGroup) return false;
    // Declared may include trailing __name__; require a prefix match on need.fields.
    if (d.fields.length < need.fields.length) return false;
    return need.fields.every((f, i) => {
      const g = d.fields[i];
      if (f.arrayConfig) return g.fieldPath === f.fieldPath && g.arrayConfig === f.arrayConfig;
      return g.fieldPath === f.fieldPath && g.order === f.order;
    });
  });
}

const indexes = JSON.parse(readFileSync(INDEXES, 'utf8')).indexes || [];
const declared = indexes.map((idx) => ({
  collectionGroup: idx.collectionGroup,
  fields: (idx.fields || []).map((f) => (
    f.arrayConfig
      ? { fieldPath: f.fieldPath, arrayConfig: f.arrayConfig }
      : { fieldPath: f.fieldPath, order: f.order }
  )),
}));

const missing = [];
const seen = new Set();
for (const file of walk(SRC)) {
  for (const need of neededFromSource(readFileSync(file, 'utf8'))) {
    const key = indexKey(need);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!covers(declared, need)) {
      missing.push({ file: relative(REPO, file), need });
    }
  }
}

if (!seen.size) {
  console.error('R20: no composite query shapes found under expo/src — parser bug?');
  process.exit(2);
}

if (missing.length) {
  console.error('R20: firestore.indexes.json missing coverage for:');
  for (const { file, need } of missing) {
    console.error(`  ${file}: ${indexKey(need)}`);
  }
  process.exit(1);
}

console.log(`R20: firestore.indexes.json covers ${seen.size} composite query shape(s)`);
