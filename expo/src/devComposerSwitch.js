// TEMPORARY composer and thumb switcher. Delete before merging; do not ship.
// To remove:
//   1. Delete this file, expo/src/devComposerSwitch.js (or revert the TEMP commit that added it).
//   2. Delete the import and <DevFrostSwitcher /> mount in expo/App.js.
//   3. Delete the import and every TEMP-COMPOSER block/line in expo/src/GlassPill.js.
import { useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const COMPOSER_VARIANTS = [
  { id: 'a', label: 'current flat 82% white' },
  { id: 'b', glass: 'regular', tint: undefined, label: 'regular, no tint' },
  { id: 'c', glass: 'regular', tint: 'rgba(255,255,255,0.3)', label: 'regular, white 0.3' },
  { id: 'd', glass: 'regular', tint: 'rgba(255,255,255,0.5)', label: 'regular, white 0.5' },
  { id: 'e', glass: 'regular', tint: 'rgba(120,120,128,0.25)', label: 'regular, gray 120/120/128 0.25' },
  { id: 'f', glass: 'clear', tint: 'rgba(255,255,255,0.35)', label: 'clear, white 0.35' },
];
export const THUMB_VARIANTS = [
  { id: '2', solid: false, label: 'frosted glass island' },
  { id: '1', solid: true, label: 'solid white #FFFFFF' },
];

let state = { composer: 0, thumb: 0 };
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => state;
export function useDevComposer() {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  return { composer: COMPOSER_VARIANTS[s.composer], thumb: THUMB_VARIANTS[s.thumb] };
}
function cycle(key, count) {
  state = { ...state, [key]: (state[key] + 1) % count };
  listeners.forEach((fn) => fn());
}

export default function DevFrostSwitcher() {
  const insets = useSafeAreaInsets();
  const { composer, thumb } = useDevComposer();
  return (
    <View pointerEvents="box-none" style={[s.root, { top: insets.top + 150 }]}>
      <Pressable testID="dev-composer-switch" accessibilityRole="button" onPress={() => cycle('composer', COMPOSER_VARIANTS.length)} style={s.chip}>
        <Text allowFontScaling={false} style={s.text}>Composer ({composer.id}): {composer.label}</Text>
      </Pressable>
      <Pressable testID="dev-thumb-switch" accessibilityRole="button" onPress={() => cycle('thumb', THUMB_VARIANTS.length)} style={s.chip}>
        <Text allowFontScaling={false} style={s.text}>Thumb ({thumb.id}): {thumb.label}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  root: { position: 'absolute', right: 12, alignItems: 'flex-end', gap: 6, zIndex: 1000, elevation: 20 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: 'rgba(30,30,36,0.90)' },
  text: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
});
