import { createContext } from 'react';
import { Platform, useColorScheme } from 'react-native';
/** True for the one masked bug-report frame: message text → soft bars, photos and contact names hidden. */
export const Redact = createContext(false);
export const moon = '#5E5CE6';
export const web = Platform.OS === 'web';
export const side = web ? 'clamp(12px, 4vw, 32px)' : 32;
export const tap = (...base) => ({ pressed }) => [...base, pressed && { opacity: 0.7, transform: [{ scale: 0.97 }] }];
export const photoMaxWidth = web ? 320 : 280;
export const light = { mode: 'light', ink: '#1c1c1c', paper: '#fff', well: '#f3f3f3', rule: '#e5e5e5', quiet: '#6a6a6a', faint: '#8a8a8a', alert: '#b3261e', bubble: '#e9e9eb', scheduled: '#e3e6f2', zen: '#d8eee2', edge: 'rgba(0,0,0,0.08)', band: 'rgba(0,0,0,0.06)', glass: 'rgba(255,255,255,0.72)' };
const dark = { mode: 'dark', ink: '#f2f2f0', paper: '#141413', well: '#242423', rule: '#3a3a38', quiet: '#a0a09c', faint: '#7a7a77', alert: '#ff8a80', bubble: '#2c2c2e', scheduled: '#2b2f3d', zen: '#1f3a2c', edge: 'rgba(255,255,255,0.12)', band: 'rgba(255,255,255,0.1)', glass: 'rgba(36,36,35,0.72)' };
const made = new Map();
export function useTheme(make) {
  const theme = useColorScheme() === 'dark' ? dark : light;
  if (!make) return theme;
  const byMode = made.get(make) || made.set(make, {}).get(make);
  return (byMode[theme.mode] ||= { ...theme, styles: make(theme) });
}
