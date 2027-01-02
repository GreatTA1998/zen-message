// TEMPORARY island variant switcher. Delete before merging PR #605.
// To remove: revert the "TEMP: island variant switcher" commit, or:
//   1. Delete this file, expo/src/devIslandSwitch.js.
//   2. Delete the import and <DevIslandSwitch /> mount in expo/App.js.
//   3. Delete the import and the TEMP-ISLAND lines in expo/src/GlassPill.js, restoring the original tint and fallback colors.
import { useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './chatTheme';

// null = keep the current theme token. Dark mode inverts the tints to light ones, as on a dark native tab bar.
// E is derived from the Podcasts screenshot: island rgb(125,128,120) beside bar rgb(155,158,151), about 20% darker.
const VARIANTS = [
  { id: 'A', light: null, dark: null },
  { id: 'B', light: 'rgba(0,0,0,0.08)', dark: 'rgba(255,255,255,0.10)' },
  { id: 'C', light: 'rgba(0,0,0,0.15)', dark: 'rgba(255,255,255,0.16)' },
  { id: 'D', light: 'rgba(0,0,0,0.22)', dark: 'rgba(255,255,255,0.22)' },
  { id: 'E', light: 'rgba(15,23,42,0.23)', dark: 'rgba(203,213,225,0.18)' },
];
let index = 0;
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => index;

export function useIslandTint(mode) {
  const v = VARIANTS[useSyncExternalStore(subscribe, snapshot, snapshot)];
  return mode === 'dark' ? v.dark : v.light;
}

export default function DevIslandSwitch() {
  const insets = useSafeAreaInsets();
  const { mode, tokens } = useTheme();
  const v = VARIANTS[useSyncExternalStore(subscribe, snapshot, snapshot)];
  const tint = v[mode === 'dark' ? 'dark' : 'light'] ?? tokens.intentThumbGlass.tint;
  const next = () => { index = (index + 1) % VARIANTS.length; listeners.forEach((fn) => fn()); };
  return (
    <View pointerEvents="box-none" style={[s.root, { top: insets.top + 150 }]}>
      <Pressable testID="dev-island-switch" accessibilityRole="button" accessibilityLabel={`Island: ${v.id}, regular glass, ${tint}`} onPress={next} style={s.chip}>
        <Text allowFontScaling={false} style={s.title}>Island: {v.id} · regular</Text>
        <Text allowFontScaling={false} style={s.value}>{tint}{v.id === 'E' ? ' · slate' : ''}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  root: { position: 'absolute', right: 12, alignItems: 'flex-end', zIndex: 1000, elevation: 20 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: 'rgba(30,30,36,0.90)', alignItems: 'flex-end' },
  title: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  value: { color: '#E4E4E7', fontSize: 12 },
});
