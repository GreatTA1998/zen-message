import { fnv } from '../../expo/src/people.js';

/** Numeric Zen ID candidates: width 2, then 3, … Leading zeros matter. */
export function* accountCodeCandidates(provider, subject, { minWidth = 2, maxWidth = 8 } = {}) {
  for (let width = minWidth; width <= maxWidth; width += 1) {
    const cap = 10 ** width;
    const start = fnv(`${provider}:${subject}`) % cap;
    for (let n = 0; n < cap; n += 1) yield String((start + n) % cap).padStart(width, '0');
  }
}

export function nextAccountCode(provider, subject, taken = () => false, opts) {
  for (const code of accountCodeCandidates(provider, subject, opts)) if (!taken(code)) return code;
  return null;
}
