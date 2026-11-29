// TEST SUPPORT ONLY: an in-memory storage for createDeviceApi.
export function memoryStorage() {
  const values = new Map();
  return { async getItem(key) { return values.has(key) ? values.get(key) : null; }, async setItem(key, value) { values.set(key, value); } };
}
