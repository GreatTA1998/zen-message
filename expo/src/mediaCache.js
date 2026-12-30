import AsyncStorage from '@react-native-async-storage/async-storage';
import { isAnyMediaRef, isMediaRef, mediaPathOf } from './mediaRef.js';

/**
 * Local-first cache for immutable `zen-media:` objects, so drawings and photos render on frame 1 like local messages.
 * Two tiers in one AsyncStorage record: small images (drawings) as `data:` URIs, everything else as its download URL.
 * The in-memory Map is hydrated once at module load; reads are synchronous.
 */
export const MEDIA_CACHE_KEY = 'zen-message.media-cache.v1';
export const DATA_MAX_BYTES = 150 * 1024;
const DATA_MAX_CHARS = 220_000; // base64 of DATA_MAX_BYTES plus the data: prefix
const DATA_CAP = 100;
const URL_CAP = 300;
const SAVE_DELAY_MS = 400;

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Pure-JS base64 (no btoa/Buffer/FileReader), identical on Hermes, web and Node. */
export function bytesToBase64(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] || 0) << 8) | (b[i + 2] || 0);
    out += ABC[(n >> 18) & 63] + ABC[(n >> 12) & 63] + (i + 1 < b.length ? ABC[(n >> 6) & 63] : '=') + (i + 2 < b.length ? ABC[n & 63] : '=');
  }
  return out;
}

const isData = (v) => typeof v === 'string' && v.startsWith('data:image/') && v.length <= DATA_MAX_CHARS;
const isUrl = (v) => typeof v === 'string' && /^https?:\/\//.test(v);
/** Drawings are uploaded as `<clientId>-s.<ext>`; photos as `-p`. */
export const isDrawingRef = (ref) => /-s\.(png|jpg|webp)$/.test(mediaPathOf(ref) || '');
const mimeOf = (ref, header) => {
  const h = String(header || '').split(';')[0].trim();
  if (/^image\/(png|jpeg|webp)$/.test(h)) return h;
  const ext = (mediaPathOf(ref) || '').split('.').pop();
  return ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
};

export function createMediaCache({ storage = AsyncStorage, fetchImpl = (...a) => fetch(...a) } = {}) {
  const data = new Map(); // ref -> data: URI, oldest-used first (Map insertion order)
  const urls = new Map(); // ref -> download URL, oldest-used first
  const inflight = new Map();
  let hydrated = false, loading = null, timer = null, dirty = false;

  const touch = (map, ref) => { const v = map.get(ref); if (v !== undefined) { map.delete(ref); map.set(ref, v); } return v ?? null; };
  const trim = (map, cap) => { while (map.size > cap) map.delete(map.keys().next().value); };

  async function write() {
    dirty = false;
    const body = JSON.stringify({ d: [...data], u: [...urls] });
    try { await storage.setItem(MEDIA_CACHE_KEY, body); } catch {
      // Storage full or unavailable: persist only the newer half; what is in memory keeps rendering either way.
      const half = (map) => [...map].slice(Math.floor(map.size / 2));
      try { await storage.setItem(MEDIA_CACHE_KEY, JSON.stringify({ d: half(data), u: half(urls) })); } catch { /* memory-only */ }
    }
  }
  function scheduleSave() {
    dirty = true;
    if (!hydrated || timer) return;
    timer = setTimeout(() => { timer = null; if (dirty) write(); }, SAVE_DELAY_MS);
  }

  function load() {
    if (loading) return loading;
    loading = (async () => {
      let saved = null;
      try { saved = JSON.parse((await storage.getItem(MEDIA_CACHE_KEY)) || 'null'); } catch { saved = null; }
      // Entries written before hydration finished are newer, so they go last and win.
      const merge = (map, rows, ok, cap, refOk = isMediaRef) => {
        const fresh = [...map]; map.clear();
        for (const row of Array.isArray(rows) ? rows : []) if (Array.isArray(row) && refOk(row[0]) && ok(row[1]) && !fresh.some(([r]) => r === row[0])) map.set(row[0], row[1]);
        for (const [r, v] of fresh) map.set(r, v);
        trim(map, cap);
      };
      merge(data, saved?.d, isData, DATA_CAP);
      merge(urls, saved?.u, isUrl, URL_CAP, isAnyMediaRef);
      for (const r of data.keys()) urls.delete(r);
      hydrated = true;
      if (dirty) scheduleSave();
    })();
    return loading;
  }

  function rememberData(ref, dataUri) {
    if (!isMediaRef(ref) || !isData(dataUri)) return false;
    data.delete(ref); data.set(ref, dataUri); urls.delete(ref);
    trim(data, DATA_CAP); scheduleSave();
    return true;
  }
  function rememberUrl(ref, url) {
    if (!isAnyMediaRef(ref) || !isUrl(url) || data.has(ref)) return false;
    urls.delete(ref); urls.set(ref, url);
    trim(urls, URL_CAP); scheduleSave();
    return true;
  }

  /** Synchronous: cached data: URI, else cached download URL, else null. */
  function peek(ref) {
    if (!isAnyMediaRef(ref)) return null;
    return touch(data, ref) ?? touch(urls, ref);
  }

  /** Bytes we already hold (own upload) → keep locally when small; otherwise keep the URL if known. */
  function rememberUpload(ref, dataUri, url) {
    const payload = typeof dataUri === 'string' ? dataUri.slice(dataUri.indexOf(',') + 1) : '';
    if (payload && payload.length <= Math.ceil(DATA_MAX_BYTES / 3) * 4 && rememberData(ref, dataUri)) return;
    if (url) rememberUrl(ref, url);
  }

  /** First load of a drawing: fetch its bytes once and keep them as a data: URI when small (≤150 KB). */
  function cacheBytes(ref, url) {
    if (!isMediaRef(ref) || !isUrl(url) || data.has(ref)) return Promise.resolve(peek(ref));
    if (inflight.has(ref)) return inflight.get(ref);
    const work = (async () => {
      try {
        const res = await fetchImpl(url);
        if (!res?.ok) return url;
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.byteLength > 0 && bytes.byteLength <= DATA_MAX_BYTES) {
          const dataUri = `data:${mimeOf(ref, res.headers?.get?.('content-type'))};base64,${bytesToBase64(bytes)}`;
          if (rememberData(ref, dataUri)) return dataUri;
        }
        rememberUrl(ref, url);
        return url;
      } catch { return url; }
      finally { inflight.delete(ref); }
    })();
    inflight.set(ref, work);
    return work;
  }

  load();
  return {
    peek, rememberData, rememberUrl, rememberUpload, cacheBytes, load,
    ready: () => load(),
    isHydrated: () => hydrated,
    /** Test helper: persist pending changes now. */
    async flush() { await load(); if (timer) { clearTimeout(timer); timer = null; } if (dirty) await write(); },
    sizes: () => ({ data: data.size, urls: urls.size }),
  };
}

const cache = createMediaCache();
export const peekMediaUri = (ref) => cache.peek(ref);
export const rememberMediaData = (ref, dataUri) => cache.rememberData(ref, dataUri);
export const rememberMediaUrl = (ref, url) => cache.rememberUrl(ref, url);
export const rememberMediaUpload = (ref, dataUri, url) => cache.rememberUpload(ref, dataUri, url);
export const cacheMediaBytes = (ref, url) => cache.cacheBytes(ref, url);
export const mediaCacheReady = () => cache.ready();
