import { useEffect, useState } from 'react';
import { loadFontPref, saveFontPref } from './session.js';

export const FONT_SCALES = [0.75, 0.875, 1, 1.125, 1.25];

let scale = 1, bold = false, sheet;
const listeners = new Set();
const emit = () => { for (const fn of listeners) fn(); };

function flatten(style) {
  if (style == null || style === false) return {};
  if (typeof style === 'number') return sheet ? sheet(style) || {} : {};
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
  return style;
}

export function scaledStyle(style, nextScale = scale, nextBold = bold) {
  const flat = flatten(style);
  const out = { ...flat };
  if (nextScale !== 1 && typeof flat.fontSize === 'number') {
    out.fontSize = flat.fontSize * nextScale;
    if (typeof flat.lineHeight === 'number') out.lineHeight = flat.lineHeight * nextScale;
  }
  if (nextBold) out.fontWeight = '700';
  return nextScale === 1 && !nextBold ? style : out;
}

export function useFont() {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn);
    loadFont().catch(() => {});
    return () => listeners.delete(fn);
  }, []);
  return { scale, bold };
}

export async function loadFont() {
  const raw = await loadFontPref();
  if (raw) {
    scale = FONT_SCALES.includes(raw.scale) ? raw.scale : 1;
    bold = raw.bold === true;
  }
  emit();
  return { scale, bold };
}

export function setFont(patch) {
  if (patch.scale != null && FONT_SCALES.includes(patch.scale)) scale = patch.scale;
  if (patch.bold != null) bold = patch.bold === true;
  emit();
  saveFontPref({ scale, bold }).catch(() => {});
  return { scale, bold };
}

export function bindFontSheet(flattenStyle) { sheet = flattenStyle; }

export function installFontScale(jsxRuntime, types) {
  const known = new Set(types.filter(Boolean));
  for (const name of ['jsx', 'jsxs', 'jsxDEV']) {
    const orig = jsxRuntime[name];
    if (typeof orig !== 'function' || orig.fontPatched) continue;
    const next = (type, props, key) => orig(type, known.has(type) && props ? { ...props, style: scaledStyle(props.style) } : props, key);
    next.fontPatched = true;
    jsxRuntime[name] = next;
  }
}
