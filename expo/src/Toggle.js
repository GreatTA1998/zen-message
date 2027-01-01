import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { moon, starColor, tap, useTheme } from './chatTheme';

/** The one switch in the app (group notify-all, bug-report messages, …): a sliding knob on a track that tints to `moon`. Anything on/off renders this. */
export function Toggle({ testID, label, value, onChange, icon = 'moon', text, textStyle, style }) {
  const { styles, mode } = useTheme(makeStyles), dark = mode === 'dark', on = useSharedValue(value ? 1 : 0), off = dark ? 'rgba(255,255,255,0.16)' : 'rgba(120,120,128,0.22)';
  useEffect(() => { on.value = withTiming(value ? 1 : 0, { duration: 200 }); }, [value, on]);
  const knobFx = useAnimatedStyle(() => ({ transform: [{ translateX: 26 * on.value }] })), trackFx = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(on.value, [0, 1], [off, moon]) }));
  return (
    <Pressable testID={testID} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: Boolean(value) }} hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }} onPress={() => onChange(!value)} style={tap(styles.row, style)}>
      <Animated.View style={[styles.track, dark && styles.trackDark, trackFx]}><Animated.View style={[styles.knob, !value && dark && styles.knobDark, knobFx]}>{icon === 'bell' ? <MaterialCommunityIcons name="bell-ring" size={17} color={value ? moon : '#9CA3AF'} /> : <Ionicons name={icon} size={17} color={value ? moon : dark ? '#636366' : '#8E8E93'} />}</Animated.View></Animated.View>
      {text ? <Text style={[styles.text, textStyle]}>{text}</Text> : null}
    </Pressable>
  );
}

/** Compact star switch row: the entire menu row is one accessible control. */
export function ToggleMenuRow({ testID, label, value, onPress, style, textStyle }) {
  const { styles, mode, quiet } = useTheme(makeStyles), dark = mode === 'dark', on = Boolean(value);
  const gold = starColor(mode);
  return (
    <Pressable testID={testID} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={onPress} style={tap(style, styles.menuRow)}>
      <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.menuIcon}>
        <MaterialCommunityIcons name={on ? 'star' : 'star-outline'} size={21} color={on ? gold : quiet} />
      </View>
      <Text style={[textStyle, styles.menuText]}>{label}</Text>
      <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.track, styles.compactTrack, dark && styles.trackDark, { backgroundColor: on ? gold : dark ? 'rgba(255,255,255,0.16)' : 'rgba(120,120,128,0.22)' }]}>
        <View style={[styles.knob, !on && dark && styles.knobDark, styles.compactKnob, { transform: [{ translateX: on ? 17 : 0 }] }]} />
      </View>
    </Pressable>
  );
}

const makeStyles = ({ ink }) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  track: { width: 60, height: 34, borderRadius: 17, padding: 2 },
  trackDark: { boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.12)' },
  knob: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', boxShadow: '0 3px 8px rgba(0,0,0,0.18), 0 1px 1px rgba(0,0,0,0.12)' },
  knobDark: { backgroundColor: '#D1D1D6' },
  text: { color: ink, fontSize: 16, lineHeight: 20, fontWeight: '600' },
  menuRow: { minHeight: 44, paddingVertical: 7 },
  menuIcon: { width: 21, height: 21, marginHorizontal: -2, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  menuText: { flex: 1, flexShrink: 1 },
  compactTrack: { width: 44, height: 27, borderRadius: 13.5, flexShrink: 0 },
  compactKnob: { width: 23, height: 23, borderRadius: 11.5 },
});
