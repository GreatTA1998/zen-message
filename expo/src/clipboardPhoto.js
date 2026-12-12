import { messagePhoto } from './delivery.js';
import { PHOTO_MAX_EDGE, PHOTO_QUALITY, encodedPhoto, fitPhotoSize } from './photoShrink.js';

export const PHOTO_PAYLOAD_LIMIT = 900000;

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function asDomNode(value) {
  if (!value || typeof value !== 'object') return null;
  if (typeof value.contains === 'function' || typeof value.tagName === 'string') return value;
  if (value.hostNode) return asDomNode(value.hostNode);
  if (typeof value.getNode === 'function') return asDomNode(value.getNode());
  if (value._nativeRef) return asDomNode(value._nativeRef);
  if (value.current) return asDomNode(value.current);
  return null;
}

export function isEditableField(node) {
  const el = asDomNode(node);
  if (!el) return false;
  const tag = String(el.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return el.isContentEditable === true || el.contentEditable === 'true';
}

/** True when a document paste event belongs to the composer, not another page field. */
export function shouldHandleComposerPaste(composerNode, eventTarget, activeElement, armed = false) {
  const root = asDomNode(composerNode);
  if (!root) return false;
  const target = asDomNode(eventTarget);
  const active = asDomNode(activeElement);
  const inside = (node) => node && (node === root || (typeof root.contains === 'function' && root.contains(node)));
  if (inside(target) || inside(active)) return true;
  if (!armed) return false;
  return !isEditableField(target) && !isEditableField(active);
}

export function dataUrlPayloadLength(value) {
  if (typeof value !== 'string') return 0;
  const match = /^data:image\/[a-z0-9.+-]+;base64,([a-z0-9+/=\s]+)$/i.exec(value.trim());
  return match ? match[1].replace(/\s+/g, '').length : 0;
}

export function bytesToDataUrl(bytes, mimeType) {
  const raw = String(mimeType || 'image/jpeg');
  let subtype = raw.includes('/') ? raw.slice(raw.indexOf('/') + 1) : raw;
  subtype = subtype.split(';')[0].trim().toLowerCase() || 'jpeg';
  if (subtype === 'jpg') subtype = 'jpeg';
  return `data:image/${subtype};base64,${bytesToBase64(bytes)}`;
}

export async function blobToDataUrl(blob, mimeType) {
  if (!blob) return null;
  try {
    const buffer = await (typeof blob.arrayBuffer === 'function' ? blob.arrayBuffer() : new Response(blob).arrayBuffer());
    return bytesToDataUrl(new Uint8Array(buffer), mimeType || blob.type);
  } catch {
    return null;
  }
}

/** Fetch a blob: or file:// URI and encode it as a data URL. */
export async function uriToDataUrl(uri, mimeType) {
  if (typeof uri !== 'string' || !uri) return null;
  try {
    const blob = await (await fetch(uri)).blob();
    return blobToDataUrl(blob, mimeType || blob.type);
  } catch {
    return null;
  }
}

export function imageFilesFromClipboardData(clipboardData) {
  if (!clipboardData) return [];
  const files = [];
  const add = (file) => {
    if (file && typeof file.type === 'string' && file.type.toLowerCase().startsWith('image/')) files.push(file);
  };
  const list = clipboardData.files;
  if (list && list.length) {
    for (let i = 0; i < list.length; i++) add(list[i]);
  }
  if (files.length) return files;
  const items = clipboardData.items;
  if (items && items.length) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || item.kind !== 'file' || typeof item.type !== 'string' || !item.type.toLowerCase().startsWith('image/')) continue;
      add(typeof item.getAsFile === 'function' ? item.getAsFile() : null);
    }
  }
  return files;
}

export function plainTextFromClipboardData(clipboardData) {
  if (!clipboardData || typeof clipboardData.getData !== 'function') return '';
  try {
    return String(clipboardData.getData('text/plain') || '');
  } catch {
    return '';
  }
}

/** Drop URL-only / filename-only clipboard text that often rides along with Copy Image. */
export function captionTextFromClipboard(text) {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (/^(https?:|data:|file:|content:)/i.test(trimmed) && !/\s/.test(trimmed)) return '';
  if (/^[\w.-]+\.(png|jpe?g|gif|webp|heic|heif|bmp|tiff?)$/i.test(trimmed)) return '';
  return text;
}

export function appendPastedText(draft, pasted) {
  const current = typeof draft === 'string' ? draft : '';
  const text = typeof pasted === 'string' ? pasted : '';
  if (!text) return current;
  if (!current) return text;
  if (current.endsWith(text)) return current;
  return current + text;
}

function loadHtmlImage(src) {
  return new Promise((resolve, reject) => {
    const Img = typeof Image !== 'undefined' ? Image : (typeof window !== 'undefined' ? window.Image : null);
    if (!Img) {
      reject(new Error('no Image'));
      return;
    }
    const img = new Img();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('decode'));
    img.src = src;
  });
}

export async function compressWithCanvas(dataUrl, { quality = PHOTO_QUALITY, maxEdge = PHOTO_MAX_EDGE } = {}) {
  if (typeof document === 'undefined' || typeof dataUrl !== 'string') return null;
  try {
    const img = await loadHtmlImage(dataUrl);
    let { width, height } = fitPhotoSize(img.naturalWidth || img.width, img.naturalHeight || img.height, maxEdge);
    if (!width || !height) return null;
    let q = quality;
    for (let i = 0; i < 8; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, width, height);
      const next = encodedPhoto(canvas.toDataURL('image/webp', q), canvas.toDataURL('image/jpeg', q));
      if (next) return next;
      ({ width, height } = fitPhotoSize(width * 0.7, height * 0.7, maxEdge));
      q = Math.max(0.15, q * 0.75);
    }
    return null;
  } catch {
    return null;
  }
}

/** Native: resize the long edge to 2048. WebP when the encoder emits it, otherwise JPEG. */
async function compressNative(dataUrl, { quality = PHOTO_QUALITY, maxEdge = PHOTO_MAX_EDGE, sourceUri } = {}) {
  const { manipulate, SaveFormat } = await import('expo-image-manipulator');
  const context = manipulate(sourceUri || dataUrl, { maxWidth: maxEdge, maxHeight: maxEdge });
  let image = await context.renderAsync();
  if (Math.max(image.width, image.height) > maxEdge) {
    context.resize(image.width >= image.height ? { width: maxEdge } : { height: maxEdge });
    image = await context.renderAsync();
  }
  let q = quality;
  for (let i = 0; i < 5; i++) {
    let format = SaveFormat.WEBP;
    let saved;
    try { saved = await image.saveAsync({ format, compress: q, base64: true }); }
    catch { saved = null; }
    const webp = typeof saved?.base64 === 'string' && saved.base64.startsWith('UklGR');
    if (!webp) {
      format = SaveFormat.JPEG;
      saved = await image.saveAsync({ format, compress: q, base64: true });
    }
    const data = typeof saved?.base64 === 'string' && saved.base64
      ? `data:image/${format === SaveFormat.WEBP ? 'webp' : 'jpeg'};base64,${saved.base64}`
      : null;
    const photo = messagePhoto(data);
    if (photo) return photo;
    q = Math.max(0.18, q * 0.72);
  }
  return null;
}

/** Web: canvas, WebP when the browser encodes it. Native: expo-image-manipulator. */
export async function defaultCompress(dataUrl, options = {}) {
  if (typeof document !== 'undefined') return compressWithCanvas(dataUrl, options);
  return compressNative(dataUrl, options);
}

/** Resize and recompress. If the compressor throws, keep the original when it still fits. */
export async function ensureMessagePhoto(dataUrl, options = {}) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
  const compress = options.compress || defaultCompress;
  try {
    const compressed = await compress(dataUrl, options);
    if (!compressed || compressed === dataUrl) return null;
    return messagePhoto(compressed);
  } catch {
    return messagePhoto(dataUrl);
  }
}

export async function photoFromUri(uri, mimeType, options = {}) {
  if (typeof uri !== 'string' || !uri) return null;
  const dataUrl = await uriToDataUrl(uri, mimeType);
  if (dataUrl) return ensureMessagePhoto(dataUrl, { ...options, sourceUri: options.sourceUri || uri });
  const compress = options.compress || defaultCompress;
  try {
    const compressed = await compress(uri, { ...options, sourceUri: uri });
    if (!compressed || compressed === uri) return null;
    return messagePhoto(compressed);
  } catch {
    return null;
  }
}

export async function photoFromClipboardData(clipboardData, options = {}) {
  const file = imageFilesFromClipboardData(clipboardData)[0];
  if (!file) return null;
  const dataUrl = await blobToDataUrl(file, file.type);
  return ensureMessagePhoto(dataUrl, options);
}

export async function photoFromPastePayload(payload, options = {}) {
  if (!payload) return null;
  if (Array.isArray(payload.uris) && payload.uris[0]) return photoFromUri(payload.uris[0], payload.mimeType, options);
  if (payload.dataUrl) return ensureMessagePhoto(payload.dataUrl, options);
  if (payload.clipboardData) return photoFromClipboardData(payload.clipboardData, options);
  return null;
}
