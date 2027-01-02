import { createContext } from 'react';
import { Platform, useColorScheme } from 'react-native';
import { themeTokens } from './themeTokens.js';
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
export const light = { tokens: themeTokens('light'), mode: 'light', modeIcon: '#1c1c1c', ink: '#1c1c1c', paper: '#fff', well: '#f3f3f3', rule: '#e5e5e5', quiet: '#6a6a6a', faint: '#8a8a8a', placeholder: '#787878', meta: '#8E8E93', link: '#0A6CFF', alert: '#b3261e', bubble: '#e9e9eb', scheduled: '#e3e6f2', zen: '#d8eee2', edge: 'rgba(0,0,0,0.08)', band: 'rgba(0,0,0,0.06)', glass: 'rgba(255,255,255,0.45)', lift: '#fff', veil: 'rgba(0,0,0,0.28)' };
const dark = { tokens: themeTokens('dark'), mode: 'dark', modeIcon: '#E6E9F0', ink: '#F2F4F8', paper: '#0E1117', well: '#1A1F2B', rule: '#2C3444', quiet: '#9AA3B5', faint: '#6B7486', placeholder: '#7F8798', meta: '#9AA3B5', link: '#4C9AFF', alert: '#ff8a80', bubble: '#1F2430', scheduled: '#2A233A', zen: '#1B2B44', edge: 'rgba(255,255,255,0.12)', band: 'rgba(255,255,255,0.1)', glass: 'rgba(26,31,43,0.45)', lift: '#2C3444', veil: 'rgba(0,0,0,0.55)' };
const made = new Map();
export function useTheme(make) {
  const theme = useColorScheme() === 'dark' ? dark : light;
  if (!make) return theme;
  const byMode = made.get(make) || made.set(make, {}).get(make);
  return (byMode[theme.mode] ||= { ...theme, styles: make(theme) });
}
