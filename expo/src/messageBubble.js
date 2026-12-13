export function messageBubbleParts(message) {
  const parts = [];
  if (message?.sticker) parts.push('sticker');
  else if (message?.photo) parts.push('photo');
  if (message?.body?.trim()) parts.push('text');
  return parts;
}

export function bubbleTone(intent) {
  return intent === 'scheduled' || intent === 'receiveBy' ? 'scheduled' : intent === 'anytime' || intent === 'timely' ? 'zen' : 'normal';
}

/** Bug-report mask: every non-space character becomes a password-style dot; spaces and line breaks stay so the shape still reads as text. */
export const maskText = (s) => String(s ?? '').replace(/\S/g, '●');
