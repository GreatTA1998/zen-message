export function messageBubbleParts(message) {
  const parts = [];
  if (message?.sticker) parts.push('sticker');
  else if (message?.photo) parts.push('photo');
  if (message?.body?.trim()) parts.push('text');
  return parts;
}

/** Delivery mode of a message: zen (anytime/timely), defer (scheduled/receiveBy) or live (realtime/urgent). */
export function bubbleMode(intent) {
  if (intent === 'scheduled' || intent === 'receiveBy') return 'defer';
  if (intent === 'realtime' || intent === 'urgent') return 'live';
  return 'zen';
}

export function isLiveIntent(intent) {
  return intent === 'realtime' || intent === 'urgent';
}

/** Bug-report mask: every non-space character becomes a password-style dot; spaces and line breaks stay so the shape still reads as text. */
export const maskText = (s) => String(s ?? '').replace(/\S/g, '●');

/** Split text into plain and http(s) link runs ({ text, url }); trailing punctuation stays plain. Used by web bubbles. */
export function linkParts(s) {
  const parts = [];
  let last = 0;
  for (const m of String(s ?? '').matchAll(/https?:\/\/[^\s<>]+/g)) {
    const url = m[0].replace(/[.,;:!?)"'\]]+$/, '');
    if (m.index > last) parts.push({ text: s.slice(last, m.index) });
    parts.push({ text: url, url });
    last = m.index + url.length;
  }
  if (last < String(s ?? '').length) parts.push({ text: s.slice(last) });
  return parts;
}
