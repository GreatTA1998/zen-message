import { messagePhoto } from './delivery.js';

/** Long edge for an uploaded photo. A phone sensor is larger than any chat display needs. */
export const PHOTO_MAX_EDGE = 2048;
export const PHOTO_QUALITY = 0.42;

export function fitPhotoSize(width, height, maxEdge = PHOTO_MAX_EDGE) {
  const w = Math.max(1, Math.round(Number(width) || 0));
  const h = Math.max(1, Math.round(Number(height) || 0));
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Prefer WebP when the encoder actually produced it. JPEG is the fallback both platforms decode. */
export function encodedPhoto(webpUrl, jpegUrl) {
  if (typeof webpUrl === 'string' && webpUrl.startsWith('data:image/webp;base64,')) return messagePhoto(webpUrl);
  return messagePhoto(jpegUrl);
}

let nativeShrink = null;
export function setNativePhotoShrink(fn) { nativeShrink = typeof fn === 'function' ? fn : null; }
export function nativePhotoShrink(uri, options) { return nativeShrink ? nativeShrink(uri, options) : null; }
