/**
 * Semantic color roles, one set per mode. Components read roles, never raw colors, so a palette change edits only this file.
 * Role identity is fixed across modes: theirBubble is always dark ink with light text, myBubble is always light with dark text.
 * island aliases theirBubble and toggleActive aliases myBubble, so "their" and "mine" read the same everywhere.
 */
const ACCENTS = Object.freeze({
  blue: '#2D2BB9',
  orange: '#BA4500',
});

/** Chat text and surface colors. */
export const CHAT_THEME_COLORS = Object.freeze({
  light: Object.freeze({ modeIcon: '#1c1c1c', ink: '#1c1c1c', paper: '#fff', well: '#f3f3f3', rule: '#e5e5e5', quiet: '#6a6a6a', faint: '#8a8a8a', placeholder: '#787878', meta: '#8E8E93', link: '#0A6CFF', alert: '#b3261e', bubble: '#e9e9eb', scheduled: '#e3e6f2', zen: '#d8eee2', edge: 'rgba(0,0,0,0.08)', band: 'rgba(0,0,0,0.06)', glass: 'rgba(255,255,255,0.45)', lift: '#fff', veil: 'rgba(0,0,0,0.28)' }),
  dark: Object.freeze({ modeIcon: '#E6E9F0', ink: '#F2F4F8', paper: '#0E1117', well: '#1A1F2B', rule: '#2C3444', quiet: '#9AA3B5', faint: '#6B7486', placeholder: '#7F8798', meta: '#9AA3B5', link: '#4C9AFF', alert: '#ff8a80', bubble: '#1F2430', scheduled: '#2A233A', zen: '#1B2B44', edge: 'rgba(255,255,255,0.12)', band: 'rgba(255,255,255,0.1)', glass: 'rgba(26,31,43,0.45)', lift: '#2C3444', veil: 'rgba(0,0,0,0.55)' }),
});

/** Shared component colors, independent of light or dark mode. */
export const COMPONENT_COLORS = Object.freeze({
  white: '#fff',
  black: '#000',
  ink: '#1c1c1c',
  error: '#DC2626',
  attachmentPreview: '#f3f3f3',
  avatarHalo: '#3f9a6e',
  drawingInk: '#FF3B30',
  googleBlue: '#4285F4',
  googleGreen: '#34A853',
  googleYellow: '#FBBC05',
  googleRed: '#EA4335',
  stickerSavedDark: '#3B82F6',
  stickerSavedLight: '#1E293B',
  toggleBellInactive: '#9CA3AF',
  toggleIconInactiveDark: '#636366',
  toggleIconInactiveLight: '#8E8E93',
  toggleKnobDark: '#D1D1D6',
  avatarDarkBg: '#2A3040',
  avatarLightBg: '#E6E7EA',
  avatarDarkText: '#C9D0DC',
  avatarLightText: '#4A4F59',
});

const LIGHT = {
  page: { bg: '#FFFFFF', veil: 'rgba(255,255,255,0.14)', sceneOpacity: 1 },
  snackbar: { text: '#1C1C1E', actionBackground: '#1C1C1E', actionText: '#FFFFFF' },
  panel: { bg: 'rgba(255,255,255,0.76)', shadow: '0 10px 28px rgba(0,0,0,0.08)' },
  text: { primary: '#1c1c1c', secondary: '#6a6a6a' },
  contactNameInactive: '#3A3A3C',
  theirBubble: { bg: 'rgba(30,41,59,0.94)', text: '#FFFFFF', secondary: '#E2E8F0', link: '#BFDBFE', inset: 'rgba(255,255,255,0.16)', track: 'rgba(255,255,255,0.24)' },
  myBubble: { bg: 'rgba(255,255,255,0.92)', text: '#1c1c1c', secondary: '#475569', link: '#1D4ED8', inset: 'rgba(15,23,42,0.08)', track: 'rgba(15,23,42,0.14)' },
  timestamp: { bg: 'rgba(255,255,255,0.64)', text: '#4A4A4F', title: '#2C2C2E' },
  composer: { nativeTint: 'rgba(255,255,255,0.45)', webBlur: 'rgba(255,255,255,0.5)', webFilter: 'blur(24px) saturate(140%)', expanded: '#FFFFFF', glass: 'rgba(255,255,255,0.82)', nativeGlass: 'rgba(255,255,255,0.82)', compact: 'rgba(255,255,255,0.92)', inset: 'rgba(255,255,255,0.88)', text: '#1C1C1E', inactiveLabel: '#48484A', placeholder: 'rgba(28,28,30,0.55)', shadow: '0 10px 28px rgba(0,0,0,0.10)', colorScheme: 'light', attachment: 'rgba(15,23,42,0.06)', pickerSelection: 'rgba(0,0,0,0.06)' },
  replyBar: { bg: 'rgba(255,255,255,0.88)', text: '#6a6a6a', shadow: '0 4px 12px rgba(0,0,0,0.08)' },
  menu: { bg: 'rgba(255,255,255,0.92)', shadow: '0 6px 20px rgba(0,0,0,0.14)' },
  reaction: { bg: 'rgba(255,255,255,0.92)', mineBg: 'rgba(30,41,59,0.14)', text: '#4A4A4F', mineText: '#1E293B', shadow: '0 1px 4px rgba(0,0,0,0.10)' },
  replyPill: { bg: 'rgba(255,255,255,0.88)', speakerBg: 'rgba(255,255,255,0.76)', line: 'rgba(30,41,59,0.16)' },
  control: { bg: 'rgba(255,255,255,0.58)' },
  badge: { bg: '#FFFFFF', star: ACCENTS.orange, reply: '#007AFF', activeBg: '#FFFFFF', activeStar: ACCENTS.orange, activeReply: '#007AFF' },
  toggle: { inactiveText: '#6a6a6a' },
  intentThumb: 'rgba(255,255,255,0.82)',
  // Native regular glass adds its own lightening; these tints target about 82% (light) and 90% (dark) effective white.
  intentThumbGlass: { tint: 'rgba(255,255,255,0.71)', moving: 'rgba(255,255,255,0.22)' },
  headerMode: { focused: ACCENTS.blue, notifyAll: ACCENTS.orange, notifyAllInactive: '#8E8E93', starInactive: '#1C1C1E' },
};

const DARK = {
  page: { bg: '#05070A', veil: 'rgba(5,7,10,0)', sceneOpacity: 1 },
  snackbar: { text: '#F2F4F8', actionBackground: '#F2F4F8', actionText: '#0E1117' },
  panel: { bg: '#000000', shadow: '0 10px 28px rgba(0,0,0,0.42)', headerGlass: 'rgba(8,12,20,0.55)', headerTint: 'rgba(8,12,20,0.35)', headerScheme: 'dark' },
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
  badge: { bg: '#000000', star: ACCENTS.orange, reply: '#70BAFF', activeBg: '#FFFFFF', activeStar: ACCENTS.orange, activeReply: '#0066E0' },
  toggle: { inactiveText: '#9AA3B5' },
  intentThumb: 'rgba(255,255,255,0.9)',
  intentThumbGlass: { tint: 'rgba(255,255,255,0.74)', moving: LIGHT.intentThumbGlass.moving },
  headerMode: { focused: ACCENTS.blue, notifyAll: ACCENTS.orange, notifyAllInactive: '#8E97A8', starInactive: '#E6E9F0' },
};

LIGHT.composer.pickerText = LIGHT.text.primary;
Object.freeze(LIGHT.composer);

function withAliases(t) {
  const intentLabel = LIGHT.composer.text;
  return Object.freeze({
    ...t,
    accents: ACCENTS,
    island: t.theirBubble,
    intentThumb: t.intentThumb,
    menuCheck: Object.freeze({ inactive: t.headerMode.notifyAllInactive, starActive: t.headerMode.notifyAll, checked: t.headerMode.focused }),
    intentZenActive: intentLabel,
    intentDeferActive: intentLabel,
    intentLiveActive: intentLabel,
    // Hold-menu status badge matches the composer's selected intent label and thumb.
    menuIntent: Object.freeze({
      bg: t.intentThumb,
      zen: intentLabel,
      defer: intentLabel,
      live: intentLabel,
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

/** Active color for a delivery intent: zen, defer and live share a neutral label color. */
export function intentActiveColor(mode, intent) {
  const t = themeTokens(typeof mode === 'object' && mode ? mode.mode : mode);
  if (intent === 'realtime') return t.intentLiveActive;
  if (intent === 'scheduled') return t.intentDeferActive;
  return t.intentZenActive;
}
