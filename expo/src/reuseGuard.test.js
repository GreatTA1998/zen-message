import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;

// One owner per shared surface, so new UI reuses it instead of re-implementing it.
const OWNERS = [
  [/expo-glass-effect|\bGlass(View|Container)\b/, 'GlassPill.js', 'Liquid Glass surfaces: render <GlassPill>'],
  [/zIndex:\s*30\b/, 'Snackbar.js', 'toasts: render <Snackbar>'],
  [/\bcomposerLift\b/, ['Snackbar.js', 'ChatScreen.js'], 'toast lift: Snackbar reads it, only ChatScreen writes it'],
  [/menu-layer|menu-backdrop/, 'ChatScreen.js', 'popovers: render inside the ChatScreen menu layer'],
];

export function reuseHits(file, source) {
  return source.split('\n').flatMap((text, i) => OWNERS
    .filter(([re, owner]) => ![owner].flat().includes(file) && re.test(text) && !/^\s*\/\//.test(text))
    .map(([, owner, why]) => ({ file, line: i + 1, owner: [owner].flat().join(' / '), why })));
}

test('shared surfaces have one owner: glass, snackbar, and the menu layer are reused, not re-made', () => {
  const dir = new URL('./', import.meta.url);
  const hits = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js')).flatMap((f) => reuseHits(f, readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(hits, [], hits.map((h) => h.file + ':' + h.line + ' belongs to ' + h.owner + ' (' + h.why + ')').join('\n'));
});

test('reuse guard flags a second owner', () => {
  assert.equal(reuseHits('X.js', "import { GlassView } from 'expo-glass-effect';").length, 1);
  assert.equal(reuseHits('X.js', 'wrap: { zIndex: 30 }').length, 1);
  assert.equal(reuseHits('X.js', '<Pressable testID="menu-backdrop" />').length, 1);
  assert.equal(reuseHits('GlassPill.js', "import { GlassView } from 'expo-glass-effect';").length, 0);
});

test('no StyleSheet.absoluteFillObject: RN 0.88 removed it, so a spread is {} on iOS and the menu layer collapsed to 0px', () => {
  const dir = new URL('./', import.meta.url);
  const hits = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js')).filter((f) => /absoluteFillObject/.test(readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(hits, [], 'use StyleSheet.absoluteFill instead');
});

/** Babel scan: a raw <Switch> or any accessibilityRole="switch" control outside Toggle.js re-makes the one shared toggle. */
export function toggleHits(file, source) {
  if (file === 'Toggle.js') return [];
  const hits = [];
  traverse(parse(source, { sourceType: 'module', plugins: ['jsx'] }), {
    JSXOpeningElement(path) { if (path.node.name.name === 'Switch') hits.push(path.node.loc.start.line); },
    JSXAttribute(path) { if (path.node.name.name === 'accessibilityRole' && path.node.value?.value === 'switch') hits.push(path.node.loc.start.line); },
  });
  return hits.map((line) => ({ file, line }));
}

test('one toggle design: only Toggle.js renders a switch (no raw <Switch>, no ad-hoc accessibilityRole="switch")', () => {
  const dir = new URL('./', import.meta.url);
  const hits = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js')).flatMap((f) => toggleHits(f, readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(hits, [], hits.map((h) => h.file + ':' + h.line + ' re-makes the toggle: render <Toggle> from Toggle.js').join('\n'));
  assert.equal(toggleHits('X.js', "import { Switch } from 'react-native'; export const A = () => <Switch value />;").length, 1);
  assert.equal(toggleHits('X.js', 'export const B = () => <Pressable accessibilityRole="switch" />;').length, 1);
  assert.equal(toggleHits('X.js', 'export const C = () => <Toggle value />;').length, 0);
  assert.equal(toggleHits('Toggle.js', 'export const D = () => <Pressable accessibilityRole="switch" />;').length, 0);
});

/** Babel scan: the one composer core lives in ComposerFooter.js; root and every reply popover render it instead of re-making it. */
export function composerHits(file, source) {
  if (file === 'ComposerFooter.js') return [];
  const hits = [];
  traverse(parse(source, { sourceType: 'module', plugins: ['jsx'] }), {
    ImportSpecifier(path) { if (/^(INTENTS|composerPlaceholder|shouldHandleComposerPaste|photoFromPastePayload)$/.test(path.node.imported.name)) hits.push(path.node.loc.start.line); },
    JSXAttribute(path) { if (path.node.name.name === 'testID' && /^(send|intent-|attach-(draw|camera|photo))/.test(path.node.value?.value || '')) hits.push(path.node.loc.start.line); },
    FunctionDeclaration(path) { if (/^[A-Z]\w*Composer/.test(path.node.id?.name || '')) hits.push(path.node.loc.start.line); },
  });
  return hits.map((line) => ({ file, line }));
}

test('one composer: only ComposerFooter.js implements it; ChatScreen renders it for the root and every reply depth', () => {
  const dir = new URL('./', import.meta.url), files = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'));
  const hits = files.flatMap((f) => composerHits(f, readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(hits, [], hits.map((h) => h.file + ':' + h.line + ' re-makes the composer: render <ComposerFooter>').join('\n'));
  const chat = readFileSync(new URL('ChatScreen.js', dir), 'utf8');
  assert.equal((chat.match(/<ComposerFooter /g) || []).length, 1);
  assert.equal(composerHits('X.js', "import { INTENTS } from './delivery'; export const A = () => INTENTS.map((i) => i.id);").length, 1);
  assert.equal(composerHits('X.js', 'export function ReplyComposer() { return <Pressable testID="send" />; }').length, 2);
  assert.equal(composerHits('X.js', 'export const B = () => <ComposerFooter compact onSend={send} />;').length, 0);
});

test('system flows use withExternalFlow so returning from them does not interrupt them with an update', async () => {
  const { fileURLToPath } = await import('node:url');
  const { join, relative } = await import('node:path');
  const base = fileURLToPath(new URL('../', import.meta.url));
  const files = [join(base, 'App.js')];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.js') && !e.name.endsWith('.test.js')) files.push(p);
    }
  };
  walk(join(base, 'src'));
  const systemCall = /^(launch(ImageLibrary|Camera)Async|getDocumentAsync|pickFileAsync|pickDirectoryAsync|request\w*Permissions?Async|preview|openURL|openSettings|shareAsync|signInAsync|openAuthSessionAsync|promptAsync)$/;
  const hits = [];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const name = relative(base, file);
    traverse(parse(source, { sourceType: 'module', plugins: ['jsx'] }), {
      CallExpression(path) {
        const c = path.node.callee;
        if (c.type !== 'MemberExpression' || c.computed || c.property.type !== 'Identifier') return;
        const object = source.slice(c.object.start, c.object.end);
        const method = c.property.name;
        if (!systemCall.test(method) && !(object === 'Share' && method === 'share')
          && !(object === 'GoogleSignin' && ['signIn', 'hasPlayServices'].includes(method))) return;
        // Following a link in a message is an ordinary departure from the app.
        if (name === 'src/ThreadMessage.js' && object === 'Linking') return;
        const wrapped = path.findParent((p) => p.isCallExpression() && p.node.callee.type === 'Identifier' && p.node.callee.name === 'withExternalFlow');
        if (!wrapped) hits.push(name + ':' + path.node.loc.start.line + ' ' + object + '.' + method);
      },
    });
  }
  assert.deepEqual(hits, []);
});
