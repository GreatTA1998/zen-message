import { useEffect, useState } from 'react';
import { loadFontPref, saveFontPref } from './session.js';

export const FONT_SCALES = [0.75, 0.875, 1, 1.125, 1.25];
let scale = FONT_SCALES.at(-1), sheet;
const listeners = new Set(), emit = () => { for (const fn of listeners) fn(); }, idle = () => scale === 1;
/** Slider geometry: stops sit INSET from each end (thumb radius); x → nearest stop index. */
export const INSET = 11;
export const snapStep = (x, width, n) => Math.max(0, Math.min(n, Math.round(((x - INSET) / Math.max(1, width - 2 * INSET)) * n)));

function flatten(style) {
  if (style == null || style === false) return {};
  if (typeof style === 'number') return sheet?.(style) || {};
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
  return style;
}
function scaledStyle(style) {
  if (idle()) return style;
  const flat = flatten(style), out = { ...flat };
  if (scale !== 1 && typeof flat.fontSize === 'number') {
    out.fontSize = flat.fontSize * scale;
    if (typeof flat.lineHeight === 'number') out.lineHeight = flat.lineHeight * scale;
  }
  return out;
}
export async function loadFont() {
  const raw = await loadFontPref();
  scale = raw && FONT_SCALES.includes(raw.scale) ? raw.scale : FONT_SCALES.at(-1);
  emit();
}
export function useFont() {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn); loadFont().catch(() => {});
    return () => listeners.delete(fn);
  }, []);
  return { scale };
}
export function setFont(patch) {
  if (FONT_SCALES.includes(patch.scale)) scale = patch.scale;
  emit(); saveFontPref({ scale }).catch(() => {});
}
export const bindFontSheet = (flattenStyle) => { sheet = flattenStyle; };
export function installFontScale(jsxRuntime, types) {
  const known = new Set(types.filter(Boolean));
  for (const name of ['jsx', 'jsxs', 'jsxDEV']) {
    const orig = jsxRuntime[name];
    if (typeof orig !== 'function' || orig.fontPatched) continue;
    jsxRuntime[name] = Object.assign((type, props, key) => orig(type, known.has(type) && props && !idle() ? { ...props, style: scaledStyle(props.style) } : props, key), { fontPatched: true });
  }
}
