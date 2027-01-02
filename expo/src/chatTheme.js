import { createContext } from 'react';
import { Platform, useColorScheme } from 'react-native';
import { CHAT_THEME_COLORS, themeTokens } from './themeTokens.js';
/** True for the one masked bug-report frame: message text → soft bars, photos and contact names hidden. */
export const Redact = createContext(false);
export const moon = themeTokens('light').headerMode.focused;
export const starColor = (mode) => themeTokens(mode).headerMode.notifyAll;
export const web = Platform.OS === 'web';
export const tap = (...base) => ({ pressed }) => [...base, pressed && { opacity: 0.7, transform: [{ scale: 0.97 }] }];
// Let the list's scroll responder win before showing feedback. Pressable adds the
// press delay to the long-press delay, so subtract it to keep holding at 320ms.
const BUBBLE_PRESS_DELAY = 120;
export const bubblePress = {
  ...(web ? { delayPressIn: BUBBLE_PRESS_DELAY } : { unstable_pressDelay: BUBBLE_PRESS_DELAY }),
  delayLongPress: 320 - BUBBLE_PRESS_DELAY,
};
export const photoMaxWidth = web ? 320 : 280;
export const light = { tokens: themeTokens('light'), mode: 'light', ...CHAT_THEME_COLORS.light };
const dark = { tokens: themeTokens('dark'), mode: 'dark', ...CHAT_THEME_COLORS.dark };
const made = new Map();
export function useTheme(make) {
  const theme = useColorScheme() === 'dark' ? dark : light;
  if (!make) return theme;
  const byMode = made.get(make) || made.set(make, {}).get(make);
  return (byMode[theme.mode] ||= { ...theme, styles: make(theme) });
}
