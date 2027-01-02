/**
 * Semantic color roles, one set per mode. Components read roles, never raw colors, so a palette change edits only this file.
 * Role identity is fixed across modes: theirBubble is always dark ink with light text, myBubble is always light with dark text.
 * island aliases theirBubble and toggleActive aliases myBubble, so "their" and "mine" read the same everywhere.
 */
const LIGHT = {
  page: { bg: '#FFFFFF', veil: 'rgba(255,255,255,0.14)', sceneOpacity: 1 },
  snackbar: { text: '#1C1C1E', actionBackground: '#1C1C1E', actionText: '#FFFFFF' },
  panel: { bg: 'rgba(255,255,255,0.76)', shadow: '0 10px 28px rgba(0,0,0,0.08)' },
  text: { primary: '#1c1c1c', secondary: '#6a6a6a' },
  contactNameInactive: '#3A3A3C',
  theirBubble: { bg: 'rgba(30,41,59,0.94)', text: '#FFFFFF', secondary: '#E2E8F0', link: '#BFDBFE', inset: 'rgba(255,255,255,0.16)', track: 'rgba(255,255,255,0.24)' },
  myBubble: { bg: 'rgba(255,255,255,0.92)', text: '#1c1c1c', secondary: '#475569', link: '#1D4ED8', inset: 'rgba(15,23,42,0.08)', track: 'rgba(15,23,42,0.14)' },
  timestamp: { bg: 'rgba(255,255,255,0.64)', text: '#4A4A4F', title: '#2C2C2E' },
  composer: { nativeTint: 'rgba(255,255,255,0.45)', webBlur: 'rgba(255,255,255,0.5)', webFilter: 'blur(24px) saturate(140%)', expanded: '#FFFFFF', glass: 'rgba(255,255,255,0.82)', nativeGlass: 'rgba(255,255,255,0.82)', compact: 'rgba(255,255,255,0.92)', inset: 'rgba(255,255,255,0.88)', text: '#1C1C1E', inactiveLabel: '#1C1C1E', placeholder: 'rgba(28,28,30,0.55)', shadow: '0 10px 28px rgba(0,0,0,0.10)', colorScheme: 'light', attachment: 'rgba(15,23,42,0.06)', pickerSelection: 'rgba(0,0,0,0.06)' },
  replyBar: { bg: 'rgba(255,255,255,0.88)', text: '#6a6a6a', shadow: '0 4px 12px rgba(0,0,0,0.08)' },
  menu: { bg: 'rgba(255,255,255,0.92)', shadow: '0 6px 20px rgba(0,0,0,0.14)' },
  reaction: { bg: 'rgba(255,255,255,0.92)', mineBg: 'rgba(30,41,59,0.14)', text: '#4A4A4F', mineText: '#1E293B', shadow: '0 1px 4px rgba(0,0,0,0.10)' },
  replyPill: { bg: 'rgba(255,255,255,0.88)', speakerBg: 'rgba(255,255,255,0.76)', line: 'rgba(30,41,59,0.16)' },
  control: { bg: 'rgba(255,255,255,0.58)' },
  badge: { bg: '#FFFFFF', star: '#D97706', reply: '#007AFF', activeBg: '#FFFFFF', activeStar: '#D97706', activeReply: '#007AFF' },
  toggle: { inactiveText: '#6a6a6a' },
  intentThumb: 'rgba(255,255,255,0.5)',
  intentThumbGlass: { tint: 'rgba(255,255,255,0.28)', moving: 'rgba(255,255,255,0.22)' },
  headerMode: { focused: '#5E5CE6', notifyAll: '#D97706', notifyAllInactive: '#8E8E93', starInactive: '#1C1C1E' },
};

const DARK = {
  page: { bg: '#05070A', veil: 'rgba(5,7,10,0.92)', sceneOpacity: 1 },
  snackbar: { text: '#F2F4F8', actionBackground: '#F2F4F8', actionText: '#0E1117' },
  panel: { bg: '#000000', shadow: '0 10px 28px rgba(0,0,0,0.42)' },
  text: { primary: '#DDE2EA', secondary: '#AEB6C3' },
  contactNameInactive: '#D1D1D6',
  theirBubble: { bg: '#4A5D78', text: '#FFFFFF', secondary: '#F1F5F9', link: '#E0EEFF', inset: 'rgba(255,255,255,0.12)', track: 'rgba(255,255,255,0.22)' },
  myBubble: { bg: '#D5DCE5', text: '#111827', secondary: '#334155', link: '#1E40AF', inset: 'rgba(15,23,42,0.10)', track: 'rgba(15,23,42,0.18)' },
  timestamp: { bg: '#202630', text: '#AEB6C3', title: '#DDE2EA' },
  composer: LIGHT.composer,
  replyBar: { bg: '#242B38', text: '#AEB6C3', shadow: '0 4px 12px rgba(0,0,0,0.35)' },
  menu: { bg: '#1A1F2B', shadow: '0 6px 20px rgba(0,0,0,0.45)' },
  reaction: { bg: '#202630', mineBg: 'rgba(255,255,255,0.16)', text: '#AEB6C3', mineText: '#FFFFFF', shadow: '0 1px 4px rgba(0,0,0,0.45)' },
  replyPill: { bg: '#202630', speakerBg: '#171C24', line: 'rgba(226,232,240,0.18)' },
  control: { bg: '#1B1F26' },
  badge: { bg: '#000000', star: '#FBBF24', reply: '#70BAFF', activeBg: '#FFFFFF', activeStar: '#B45309', activeReply: '#0066E0' },
  toggle: { inactiveText: '#9AA3B5' },
  intentThumb: LIGHT.intentThumb,
  intentThumbGlass: LIGHT.intentThumbGlass,
  intentBlueTint: 0.5,
  menuIntentBg: 'rgba(255,255,255,0.12)',
  headerMode: { focused: '#5E5CE6', notifyAll: '#F59E0B', notifyAllInactive: '#8E97A8', starInactive: '#8E97A8' },
};

LIGHT.composer.pickerText = LIGHT.text.primary;
Object.freeze(LIGHT.composer);

function tintTowardsWhite(hex, amount) {
  return '#' + [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(c + (255 - c) * amount).toString(16).padStart(2, '0');
  }).join('').toUpperCase();
}

function withAliases(t) {
  const menuIntentBlue = t.intentBlueTint ? tintTowardsWhite(t.headerMode.focused, t.intentBlueTint) : t.headerMode.focused;
  const intentBlue = LIGHT.headerMode.focused;
  return Object.freeze({
    ...t,
    island: t.theirBubble,
    intentThumb: t.intentThumb,
    menuCheck: Object.freeze({ inactive: t.headerMode.notifyAllInactive, starActive: t.headerMode.notifyAll, checked: t.headerMode.focused }),
    intentZenActive: intentBlue,
    intentDeferActive: intentBlue,
    intentLiveActive: LIGHT.headerMode.notifyAll,
    // The message menu keeps its own surface, so its intent badge follows the mode.
    menuIntent: Object.freeze({
      bg: t.menuIntentBg ?? LIGHT.intentThumb,
      zen: menuIntentBlue,
      defer: menuIntentBlue,
      live: t.headerMode.notifyAll,
    }),
    toggleActive: Object.freeze({ bg: t.myBubble.bg, text: t.myBubble.text }),
  });
}

export const THEME_TOKENS = Object.freeze({ light: withAliases(LIGHT), dark: withAliases(DARK) });

/** Tokens for a mode ('dark' or anything else for light). */
export function themeTokens(mode) {
  return THEME_TOKENS[mode === 'dark' ? 'dark' : 'light'];
}

/** Bubble role for a message: incoming uses theirBubble, outgoing uses myBubble. */
export function bubbleRole(incoming, mode) {
  const t = themeTokens(mode);
  return incoming ? t.theirBubble : t.myBubble;
}

/** Active color for a delivery intent: zen and defer use focused blue; live uses the notify-all star. */
export function intentActiveColor(mode, intent) {
  const t = themeTokens(typeof mode === 'object' && mode ? mode.mode : mode);
  if (intent === 'realtime') return t.intentLiveActive;
  if (intent === 'scheduled') return t.intentDeferActive;
  return t.intentZenActive;
}
