import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const mem = new Map();
await mock.module('@react-native-async-storage/async-storage', {
  defaultExport: {
    getItem: async (key) => (mem.has(key) ? mem.get(key) : null),
    setItem: async (key, value) => { mem.set(key, value); },
    removeItem: async (key) => { mem.delete(key); },
  },
});

test('default font prefs pass Text props through; scale and bold persist and apply', async () => {
  const { installFontScale, loadFont, setFont } = await import('./fontPrefs.js');
  const Text = function Text() {};
  const seen = [];
  const jsx = { jsx: (type, props) => { seen.push(props); return props; }, jsxs: (type, props) => props };
  const TextInput = function TextInput() {};
  installFontScale(jsx, [Text, TextInput]);
  const plain = { style: { fontSize: 16, lineHeight: 20 } };
  assert.equal(jsx.jsx(Text, plain), plain);
  setFont({ scale: 1.25, bold: true });
  await Promise.resolve();
  assert.deepEqual(JSON.parse(mem.get('zen-message.font')), { scale: 1.25, bold: true });
  assert.deepEqual(jsx.jsx(Text, plain).style, { fontSize: 20, lineHeight: 25, fontWeight: '700' });
  assert.deepEqual(jsx.jsx(TextInput, plain).style, { fontSize: 20, lineHeight: 25, fontWeight: '700' });
  mem.set('zen-message.font', JSON.stringify({ scale: 0.75, bold: false }));
  await loadFont();
  assert.equal(jsx.jsx(Text, plain).style.fontSize, 12);
});
