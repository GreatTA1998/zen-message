import { isAttachmentFallbackBody } from './attachments.js';

export function messageBubbleParts(message) {
  const parts = [];
  if (message?.sticker) parts.push('sticker');
  else if (message?.photo) parts.push('photo');
  else if (message?.file && typeof message.file === 'object') parts.push('file');
  if (message?.body?.trim() && !(message?.file && isAttachmentFallbackBody(message.body, message.file))) parts.push('text');
  return parts;
}

import { bubbleRole } from './themeTokens.js';

/**
 * Bubble color depends only on who sent it, never on light/dark theme or delivery mode.
 * Incoming (theirs) is always dark ink with light text; outgoing (mine) is always light with dark text.
 */
/** { fill, text, link, secondary, inset, track } from the theirBubble / myBubble roles. */
export function bubbleColors(incoming, mode) {
  const { bg, text, link, secondary, inset, track } = bubbleRole(incoming, mode);
  return { fill: bg, text, link, secondary, inset, track };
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
