import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { moon, starColor, tap, useTheme } from './chatTheme';

import { COMPONENT_COLORS } from './themeTokens.js';
/** The one switch in the app (group notify-all, bug-report messages, …): a sliding knob on a track that tints to `moon`. Anything on/off renders this. */
export function Toggle({ testID, label, value, onChange, icon = 'moon', text, textStyle, style }) {
  const { styles, mode } = useTheme(makeStyles), dark = mode === 'dark', on = useSharedValue(value ? 1 : 0), off = dark ? 'rgba(255,255,255,0.16)' : 'rgba(120,120,128,0.22)';
  useEffect(() => { on.value = withTiming(value ? 1 : 0, { duration: 200 }); }, [value, on]);
  const knobFx = useAnimatedStyle(() => ({ transform: [{ translateX: 26 * on.value }] })), trackFx = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(on.value, [0, 1], [off, moon]) }));
  return (
    <Pressable testID={testID} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: Boolean(value) }} hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }} onPress={() => onChange(!value)} style={tap(styles.row, style)}>
      <Animated.View style={[styles.track, dark && styles.trackDark, trackFx]}><Animated.View style={[styles.knob, !value && dark && styles.knobDark, knobFx]}>{icon === 'bell' ? <MaterialCommunityIcons name="bell-ring" size={17} color={value ? moon : COMPONENT_COLORS.toggleBellInactive} /> : <Ionicons name={icon} size={17} color={value ? moon : dark ? COMPONENT_COLORS.toggleIconInactiveDark : COMPONENT_COLORS.toggleIconInactiveLight} />}</Animated.View></Animated.View>
      {text ? <Text style={[styles.text, textStyle]}>{text}</Text> : null}
    </Pressable>
  );
}

/** Menu row whose star or checkbox is itself the toggle. */
export function ToggleMenuRow({ testID, label, value, onPress, style, textStyle, kind = 'star' }) {
  const { styles, tokens } = useTheme(makeStyles), on = Boolean(value), checkbox = kind === 'checkbox';
  const name = checkbox ? (on ? 'checkbox-marked' : 'checkbox-blank-outline') : (on ? 'star' : 'star-outline');
  const color = on ? (checkbox ? tokens.menuCheck.checked : tokens.menuCheck.starActive) : tokens.menuCheck.inactive;
  return (
    <Pressable testID={testID} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={onPress} style={tap(style, styles.menuRow)}>
      <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.menuIcon}>
        <MaterialCommunityIcons name={name} size={21} color={color} />
      </View>
      <Text style={[textStyle, styles.menuText]}>{label}</Text>
    </Pressable>
  );
}

const makeStyles = ({ ink }) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  track: { width: 60, height: 34, borderRadius: 17, padding: 2 },
  trackDark: { boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.12)' },
  knob: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: COMPONENT_COLORS.white, boxShadow: '0 3px 8px rgba(0,0,0,0.18), 0 1px 1px rgba(0,0,0,0.12)' },
  knobDark: { backgroundColor: COMPONENT_COLORS.toggleKnobDark },
  text: { color: ink, fontSize: 16, lineHeight: 20, fontWeight: '600' },
  menuRow: { minHeight: 44, paddingVertical: 7 },
  menuIcon: { width: 21, height: 21, marginHorizontal: -2, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  menuText: { flex: 1, flexShrink: 1 },
});
