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
const QUERY = /query\(\s*collection\([\s\S]*?\)\s*,\s*where\(\s*['"](\w+)['"]\s*,\s*['"]array-contains['"][\s\S]*?orderBy\(\s*['"](\w+)['"](?:\s*,\s*['"](asc|desc)['"])?\s*\)\s*,\s*(limitToLast|limit)\s*\(/g;

function neededFromSource(text) {
  const needs = [];
  if (!COLLECTION.test(text)) return needs;
  COLLECTION.lastIndex = 0;
  for (const m of text.matchAll(QUERY)) {
    const [, equalityField, orderField, dir, limitKind] = m;
    const orderDesc = dir === 'desc';
    const reverse = limitKind === 'limitToLast';
    const order = (orderDesc !== reverse) ? 'DESCENDING' : 'ASCENDING';
    needs.push({
      collectionGroup: 'zenMessages',
      fields: [
        { fieldPath: equalityField, arrayConfig: 'CONTAINS' },
        { fieldPath: orderField, order },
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
