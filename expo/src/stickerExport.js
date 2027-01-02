import { COMPONENT_COLORS } from './themeTokens.js';
const ink = COMPONENT_COLORS.ink;
export const STROKE_WIDTH = 4;
const MIN_CROP = 48;

export function hasDrawnInk(strokes) {
  return strokes.some((stroke) => stroke.length > 1);
}

export function clampCrop(crop, canvasWidth, canvasHeight) {
  if (!crop || canvasWidth <= 0 || canvasHeight <= 0) return null;
  const width = Math.min(Math.max(1, crop.width), canvasWidth);
  const height = Math.min(Math.max(1, crop.height), canvasHeight);
  return {
    x: Math.min(Math.max(0, crop.x), canvasWidth - width),
    y: Math.min(Math.max(0, crop.y), canvasHeight - height),
    width,
    height,
  };
}

export function applyCropDrag(crop, mode, dx, dy, canvasWidth, canvasHeight, minSize = MIN_CROP) {
  if (!crop) return null;
  let { x, y, width, height } = crop;
  if (mode === 'move') {
    return clampCrop({ x: x + dx, y: y + dy, width, height }, canvasWidth, canvasHeight);
  }
  let right = x + width;
  let bottom = y + height;
  if (mode.includes('w')) x = Math.min(right - minSize, Math.max(0, x + dx));
  if (mode.includes('e')) right = Math.max(x + minSize, Math.min(canvasWidth, right + dx));
  if (mode.includes('n')) y = Math.min(bottom - minSize, Math.max(0, y + dy));
  if (mode.includes('s')) bottom = Math.max(y + minSize, Math.min(canvasHeight, bottom + dy));
  return { x, y, width: right - x, height: bottom - y };
}

function strokePath(ctx, stroke) {
  if (!stroke || stroke.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(stroke[0].x, stroke[0].y);
  for (let i = 1; i < stroke.length; i += 1) ctx.lineTo(stroke[i].x, stroke[i].y);
  ctx.stroke();
}

export function paintStrokes(ctx, strokes, width, height, origin = null, color = ink) {
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = STROKE_WIDTH;
  if (origin) {
    ctx.save();
    ctx.translate(-origin.x, -origin.y);
  }
  for (const stroke of strokes) strokePath(ctx, stroke);
  if (origin) ctx.restore();
}

/** Longest base64 payload a message may carry (same cap as messagePhoto in delivery.js). */
const STICKER_MAX_BASE64 = 900000;
/** Drawings are shown at ~148pt; 2 output pixels per point is plenty. 3x phones would otherwise make 2.25x bigger PNGs. */
const STICKER_PX_PER_PT = 2;
/** Factor for the off-screen export view so captured pixels = crop points × min(deviceRatio, STICKER_PX_PER_PT). */
export function exportScale(pixelRatio, maxPxPerPt = STICKER_PX_PER_PT) {
  const ratio = Number(pixelRatio) > 0 ? Number(pixelRatio) : 1;
  return Math.min(1, maxPxPerPt / ratio);
}
/** First capture that fits the message size cap wins (PNG, then JPEG on the opaque paper background). */
export async function captureWithinCap(capture, { maxBase64 = STICKER_MAX_BASE64 } = {}) {
  for (const attempt of [{ format: 'png', mime: 'image/png' }, { format: 'jpg', quality: 0.85, mime: 'image/jpeg' }, { format: 'jpg', quality: 0.6, mime: 'image/jpeg' }]) {
    const base64 = await capture({ format: attempt.format, quality: attempt.quality ?? 1, result: 'base64' });
    if (typeof base64 === 'string' && base64 && base64.length <= maxBase64) return `data:${attempt.mime};base64,${base64}`;
  }
  return null;
}
