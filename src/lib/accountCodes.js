function fnv(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return hash >>> 0;
}

/** Yield numeric Zen ID candidates: width 2, then 3, … Leading zeros matter. Legacy letter codes are never minted. */
export function* accountCodeCandidates(provider, subject, { minWidth = 2, maxWidth = 8 } = {}) {
  for (let width = minWidth; width <= maxWidth; width += 1) {
    const cap = 10 ** width;
    const start = fnv(`${provider}:${subject}`) % cap;
    for (let n = 0; n < cap; n += 1) yield String((start + n) % cap).padStart(width, '0');
  }
}

/** Next free numeric Zen ID at the smallest width that still has a slot. */
export function nextAccountCode(provider, subject, taken = () => false, opts) {
  for (const code of accountCodeCandidates(provider, subject, opts)) if (!taken(code)) return code;
  return null;
}
