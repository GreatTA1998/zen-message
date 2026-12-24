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

test('default font prefs pass Text props through; scale persists and applies; bold is gone', async () => {
  const { installFontScale, loadFont, setFont, snapStep, INSET } = await import('./fontPrefs.js');
  const Text = function Text() {};
  const seen = [];
  const jsx = { jsx: (type, props) => { seen.push(props); return props; }, jsxs: (type, props) => props };
  const TextInput = function TextInput() {};
  installFontScale(jsx, [Text, TextInput]);
  const plain = { style: { fontSize: 16, lineHeight: 20 } };
  // no saved choice yet: default is 1.25, and merely loading never writes a choice
  assert.equal(mem.has('zen-message.font'), false);
  assert.deepEqual(jsx.jsx(Text, plain).style, { fontSize: 20, lineHeight: 25 });
  await loadFont();
  assert.deepEqual(jsx.jsx(Text, plain).style, { fontSize: 20, lineHeight: 25 });
  assert.equal(mem.has('zen-message.font'), false);
  setFont({ scale: 1.25, bold: true });
  await Promise.resolve();
  assert.deepEqual(JSON.parse(mem.get('zen-message.font')), { scale: 1.25 });
  assert.deepEqual(jsx.jsx(Text, plain).style, { fontSize: 20, lineHeight: 25 });
  assert.deepEqual(jsx.jsx(TextInput, plain).style, { fontSize: 20, lineHeight: 25 });
  mem.set('zen-message.font', JSON.stringify({ scale: 0.75, bold: true }));
  await loadFont();
  assert.deepEqual(jsx.jsx(Text, plain).style, { fontSize: 20, lineHeight: 25 });
  mem.set('zen-message.font', JSON.stringify({ scale: 0.875 }));
  await loadFont();
  assert.deepEqual(jsx.jsx(Text, plain).style, { fontSize: 20, lineHeight: 25 });
  // an explicitly chosen 1 (since removed) is no longer a stop
  mem.set('zen-message.font', JSON.stringify({ scale: 1 }));
  await loadFont();
  assert.deepEqual(jsx.jsx(Text, plain).style, { fontSize: 20, lineHeight: 25 }); // removed smallest stop 1 falls back to the default
  // every remaining/new stop is honoured, including the new largest 1.625
  for (const [stop, size] of [[1.125, 18], [1.375, 22], [1.5, 24], [1.625, 26]]) {
    setFont({ scale: stop });
    await Promise.resolve();
    assert.deepEqual(JSON.parse(mem.get('zen-message.font')), { scale: stop });
    assert.deepEqual(jsx.jsx(Text, plain).style, { fontSize: size, lineHeight: size * 1.25 });
  }
  setFont({ scale: 1 });
  await Promise.resolve();
  assert.deepEqual(JSON.parse(mem.get('zen-message.font')), { scale: 1.625 }); // 1 is no longer selectable; the previous choice is kept
  // a saved choice that is no longer a valid stop falls back to the default
  mem.set('zen-message.font', JSON.stringify({ scale: 3 }));
  await loadFont();
  assert.deepEqual(jsx.jsx(Text, plain).style, { fontSize: 20, lineHeight: 25 });
  // stepped slider: 5 stops across a 200pt track, stops inset by the thumb radius
  assert.equal(INSET, 11);
  assert.deepEqual([0, 11, 50, 100, 140, 189, 300].map((x) => snapStep(x, 200, 4)), [0, 0, 1, 2, 3, 4, 4]);
  assert.equal(snapStep(5, 0, 4), 0);
});
