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

test('font scale and bold persist locally and apply to text style', async () => {
  const { loadFont, scaledStyle, setFont } = await import('./fontPrefs.js');
  await loadFont();
  setFont({ scale: 1.25, bold: true });
  await Promise.resolve();
  assert.deepEqual(JSON.parse(mem.get('zen-message.font')), { scale: 1.25, bold: true });
  assert.deepEqual(await loadFont(), { scale: 1.25, bold: true });
  assert.deepEqual(scaledStyle({ fontSize: 16, lineHeight: 20 }), {
    fontSize: 20, lineHeight: 25, fontWeight: '700',
  });
});
