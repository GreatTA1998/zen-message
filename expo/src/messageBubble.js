import { isAttachmentFallbackBody } from './attachments.js';

export function messageBubbleParts(message) {
  const parts = [];
  if (message?.sticker) parts.push('sticker');
  else if (message?.photo) parts.push('photo');
  else if (message?.file && typeof message.file === 'object') parts.push('file');
  if (message?.body?.trim() && !(message?.file && isAttachmentFallbackBody(message.body, message.file))) parts.push('text');
  return parts;
}

/**
 * Bubble color depends only on who sent it and light/dark theme, never on delivery mode (shown in the long-press menu).
 * Incoming keeps the frosted neutral; outgoing is inverted (Deep Slate in light, Soft Frost in dark), matching the S1 composer pill.
 */
const BUBBLES = {
  in: { light: { fill: 'rgba(255,255,255,0.92)' }, dark: { fill: 'rgba(34,40,54,0.92)' } },
  out: {
    light: { fill: 'rgba(30,41,59,0.94)', text: '#FFFFFF', link: '#93C5FD' },
    dark: { fill: 'rgba(226,232,240,0.94)', text: '#0F172A', link: '#1D4ED8' },
  },
};

/** { fill, text?, link? }; outgoing carries its own text/link colors, incoming falls back to the theme ink/link. */
export function bubbleColors(incoming, mode) {
  return BUBBLES[incoming ? 'in' : 'out'][mode === 'dark' ? 'dark' : 'light'];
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
