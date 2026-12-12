import { createElement, forwardRef, useEffect, useState } from 'react';

export const FONT_KEY = 'zen-message.font';
export const FONT_SCALES = [0.75, 0.875, 1, 1.125, 1.25];

let scale = 1, bold = false, store, sheet;
const listeners = new Set();
const emit = () => { for (const fn of listeners) fn(); };

export const fontNow = () => ({ scale, bold });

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
  return fontNow();
}

async function disk(next) {
  if (next) store = next;
  if (!store) store = (await import('@react-native-async-storage/async-storage')).default;
  return store;
}

export async function loadFont(next) {
  try {
    const raw = JSON.parse((await (await disk(next)).getItem(FONT_KEY)) || 'null');
    if (raw && typeof raw === 'object') {
      scale = FONT_SCALES.includes(raw.scale) ? raw.scale : 1;
      bold = raw.bold === true;
    }
  } catch { /* keep the last good setting */ }
  emit();
  return fontNow();
}

export function setFont(patch) {
  if (patch.scale != null && FONT_SCALES.includes(patch.scale)) scale = patch.scale;
  if (patch.bold != null) bold = patch.bold === true;
  emit();
  disk().then((s) => s.setItem(FONT_KEY, JSON.stringify({ scale, bold }))).catch(() => {});
  return fontNow();
}

export function bindFontSheet(flatten) { sheet = flatten; }

export function wrapFont(Orig, name) {
  if (!Orig || Orig.fontWrapped) return Orig;
  const Wrapped = forwardRef((props, ref) => createElement(Orig, { ...props, ref, style: scaledStyle(props.style) }));
  Wrapped.fontWrapped = true;
  Wrapped.displayName = name;
  return Wrapped;
}
