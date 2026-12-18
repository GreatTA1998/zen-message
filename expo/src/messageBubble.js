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

/**
 * Bubble fill depends only on delivery mode and light/dark theme, never on who sent it:
 * who sent it is shown solely by alignment and the pointed tail.
 * zen = crisp frosted white / dark neutral, defer = soft frosted sage, live = soft pastel lavender.
 */
const BUBBLE_FILLS = {
  zen: { light: 'rgba(255,255,255,0.92)', dark: 'rgba(34,40,54,0.92)' },
  defer: { light: 'rgba(214,238,222,0.94)', dark: 'rgba(30,60,46,0.94)' },
  live: { light: 'rgba(227,230,245,0.94)', dark: 'rgba(46,38,68,0.94)' },
};

export function bubbleFill(intent, mode) {
  return BUBBLE_FILLS[bubbleMode(intent)][mode === 'dark' ? 'dark' : 'light'];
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
