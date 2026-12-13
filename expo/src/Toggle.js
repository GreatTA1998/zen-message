import { useEffect } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { moon, tap, useTheme } from './chatTheme';
import { StarIcon } from './StarIcon';

/** The one switch in the app (Open to all messages, bug-report messages, …): a sliding knob on a track that tints to `moon`. Anything on/off renders this. */
export function Toggle({ testID, label, value, onChange, icon = 'moon', onColor = moon, text, textStyle, style }) {
  const { styles, mode } = useTheme(makeStyles), dark = mode === 'dark', on = useSharedValue(value ? 1 : 0), off = dark ? 'rgba(255,255,255,0.16)' : 'rgba(120,120,128,0.22)';
  useEffect(() => { on.value = withTiming(value ? 1 : 0, { duration: 200 }); }, [value, on]);
  const knobFx = useAnimatedStyle(() => ({ transform: [{ translateX: 26 * on.value }] })), trackFx = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(on.value, [0, 1], [off, onColor]) }));
  return (
    <Pressable testID={testID} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: Boolean(value) }} hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }} onPress={() => onChange(!value)} style={tap(styles.row, style)}>
      <Animated.View style={[styles.track, dark && styles.trackDark, trackFx]}><Animated.View style={[styles.knob, !value && dark && styles.knobDark, knobFx]}>{icon === 'star' ? <StarIcon color={value ? onColor : '#9CA3AF'} /> : <Ionicons name={icon} size={17} color={value ? onColor : dark ? '#636366' : '#8E8E93'} />}</Animated.View></Animated.View>
      {text ? <Text style={[styles.text, textStyle]}>{text}</Text> : null}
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
});
