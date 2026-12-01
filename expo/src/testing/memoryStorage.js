import { mediaPath, mediaRef } from '../mediaRef.js';

// TEST SUPPORT ONLY: an in-memory storage for createDeviceApi (with in-memory media, like Firebase Storage).
export function memoryStorage() {
  const values = new Map(), media = new Map();
  return { async getItem(key) { return values.has(key) ? values.get(key) : null; }, async setItem(key, value) { values.set(key, value); }, async putMedia(id, data) { const ref = mediaRef(mediaPath('memory', id, /^data:(image\/[a-z]+);/.exec(data)?.[1])); media.set(ref, data); return ref; }, async getMedia(ref) { return media.get(ref) ?? null; } };
}
