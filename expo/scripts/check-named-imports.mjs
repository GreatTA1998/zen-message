#!/usr/bin/env node
// Fails when a file imports a name that the resolved module does not export.
// Metro does not check this: the missing export is simply `undefined`, and calling it throws
// "undefined is not a function" on the device. That is how the iOS 1.0.2 "Will reply soon" OTA broke:
// ChatScreen imported `doc` from './data/firebase', which the 1.0.2 JS-SDK wrapper did not export.
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { parse } = require('@babel/parser');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLATFORMS = ['native', 'ios'];

function files(dir) {
  return readdirSync(dir, { recursive: true })
    .map((f) => path.join(dir, f))
    .filter((f) => /\.js$/.test(f) && !/\.test\.js$/.test(f) && !f.includes('/testing/') && statSync(f).isFile());
}

function resolveLocal(fromFile, spec, platform) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [];
  for (const p of platform) candidates.push(`${base}.${p}.js`);
  candidates.push(`${base}.js`, base, path.join(base, 'index.js'));
  return candidates.find((c) => existsSync(c) && statSync(c).isFile()) || null;
}

function parseFile(file) {
  return parse(readFileSync(file, 'utf8'), { sourceType: 'module', plugins: ['jsx'] });
}

const exportCache = new Map();
/** Exported names of a local module, following `export * from` and `export { x } from`. Null when unknown. */
function exportedNames(file, platform, seen = new Set()) {
  const key = file + '|' + platform.join(',');
  if (exportCache.has(key)) return exportCache.get(key);
  if (seen.has(file)) return new Set();
  seen.add(file);
  const names = new Set();
  let ast;
  try { ast = parseFile(file); } catch { return null; }
  for (const node of ast.program.body) {
    if (node.type === 'ExportDefaultDeclaration') names.add('default');
    if (node.type === 'ExportAllDeclaration') {
      const target = node.source.value.startsWith('.') ? resolveLocal(file, node.source.value, platform) : null;
      const inner = target ? exportedNames(target, platform, seen) : null;
      if (!inner) { names.unknown = true; continue; }
      for (const n of inner) if (n !== 'default') names.add(n);
    }
    if (node.type !== 'ExportNamedDeclaration') continue;
    for (const s of node.specifiers || []) names.add(s.exported.name || s.exported.value);
    const d = node.declaration;
    if (!d) continue;
    if (d.type === 'VariableDeclaration') {
      for (const decl of d.declarations) collectPattern(decl.id, names);
    } else if (d.id?.name) names.add(d.id.name);
  }
  if (names.unknown) return null;
  exportCache.set(key, names);
  return names;
}

function collectPattern(id, names) {
  if (!id) return;
  if (id.type === 'Identifier') names.add(id.name);
  else if (id.type === 'ObjectPattern') for (const p of id.properties) collectPattern(p.value || p.argument, names);
  else if (id.type === 'ArrayPattern') for (const e of id.elements) collectPattern(e, names);
  else if (id.type === 'RestElement') collectPattern(id.argument, names);
  else if (id.type === 'AssignmentPattern') collectPattern(id.left, names);
}

export function missingNamedImports({ platform = PLATFORMS, dirs = ['src', '.'] } = {}) {
  const list = new Set();
  for (const d of dirs) {
    const abs = path.join(root, d);
    if (d === '.') {
      for (const f of readdirSync(abs)) if (/^(App|index)\.js$/.test(f)) list.add(path.join(abs, f));
    } else if (existsSync(abs)) for (const f of files(abs)) list.add(f);
  }
  const problems = [];
  for (const file of list) {
    let ast;
    try { ast = parseFile(file); } catch { continue; }
    for (const node of ast.program.body) {
      if (node.type !== 'ImportDeclaration') continue;
      const spec = node.source.value;
      if (!spec.startsWith('.')) continue;
      const target = resolveLocal(file, spec, platform);
      if (!target) continue;
      const names = exportedNames(target, platform);
      if (!names) continue;
      for (const s of node.specifiers) {
        if (s.type !== 'ImportSpecifier') continue;
        const imported = s.imported.name || s.imported.value;
        if (!names.has(imported)) problems.push(`${path.relative(root, file)}: '${imported}' is not exported by ${path.relative(root, target)}`);
      }
    }
  }
  return problems;
}

/** The account menu version line must work on every supported binary, including iOS 1.0.2. */
function versionCompatibilityProblems() {
  const problems = [];
  const allowed = {
    'src/installedVersion.js': ['expo-modules-core'],
    'src/UpdateStatusRow.js': ['react', 'react-native', 'expo-constants', 'expo-updates', '@react-native-async-storage/async-storage', './installedVersion.js', './silentUpdate'],
  };
  for (const [file, permitted] of Object.entries(allowed)) {
    const abs = path.join(root, file);
    if (!existsSync(abs)) { problems.push(file + ': version display file is missing'); continue; }
    const ast = parseFile(abs);
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      let spec = null;
      if (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') spec = node.source?.value;
      if (node.type === 'ImportExpression') spec = node.source?.value ?? '<dynamic>';
      if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' && node.callee.name === 'require') spec = node.arguments[0]?.value ?? '<dynamic>';
      if (spec != null && !permitted.includes(spec)) problems.push(file + ": '" + spec + "' is not an approved module for the version display on older runtimes");
      for (const [key, value] of Object.entries(node)) if (key !== 'loc' && key !== 'start' && key !== 'end') visit(value);
    };
    visit(ast.program);
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = [...missingNamedImports({ platform: ['native', 'ios'] }), ...missingNamedImports({ platform: ['native', 'android'] }), ...missingNamedImports({ platform: ['web'] })];
  const unique = [...new Set([...problems, ...versionCompatibilityProblems()])];
  if (unique.length) {
    console.error('check-named-imports FAIL');
    for (const p of unique) console.error('  ' + p);
    process.exit(1);
  }
  console.log('check-named-imports PASS');
}
