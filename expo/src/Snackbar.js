import { useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Animated, { FadeIn, FadeOut, makeMutable, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useTheme, tap } from './chatTheme';
import { GlassPill } from './GlassPill';
import { useKeyboardInset } from './useKeyboardInset';
import { UPDATE_NOTICE_MS, swipeDismisses } from './appUpdate';

/** Measured height of the floating composer pill (ChatScreen keeps it current) so every snackbar clears it. */
export const composerLift = makeMutable(96);

/** Bottom snackbar above keyboard + composer: close tap, finger-tracking swipe-down dismiss, optional auto-hide. */
export function Snackbar({ testID = 'snackbar', text, onDismiss, durationMs = UPDATE_NOTICE_MS, showSpinner = false }) {
  const [, keyboard] = useKeyboardInset(), startY = useRef(0), dragY = useSharedValue(0), { ink, faint, styles: s } = useTheme(makeStyles);
  const lift = useAnimatedStyle(() => ({ bottom: composerLift.value + 8 + keyboard.value, transform: [{ translateY: dragY.value }] }));
  const release = (dy) => { if (swipeDismisses(dy)) onDismiss?.(); else dragY.value = withSpring(0); };
  useEffect(() => {
    dragY.value = 0;
    const t = text && onDismiss && durationMs != null ? setTimeout(onDismiss, durationMs) : null;
    return () => clearTimeout(t);
  }, [text, onDismiss, durationMs, dragY]);
  if (!text) return null;
  return (
    <Animated.View testID={testID} entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={[s.wrap, lift]} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={(e) => { startY.current = e.nativeEvent.pageY; }} onResponderMove={(e) => { dragY.value = Math.max(0, e.nativeEvent.pageY - startY.current); }} onResponderRelease={(e) => release(e.nativeEvent.pageY - startY.current)} onResponderTerminate={() => release(0)}>
      <GlassPill style={s.bar}>
        {showSpinner ? <ActivityIndicator testID={`${testID}-spinner`} color={ink} /> : null}
        <Text style={s.text}>{text}</Text>
        <Pressable testID={`${testID}-close`} accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDismiss} hitSlop={10} style={tap(s.close)}><Feather name="x" size={16} color={faint} /></Pressable>
      </GlassPill>
    </Animated.View>
  );
}

const makeStyles = ({ ink }) => StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 30 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%', maxWidth: 480, borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden', paddingLeft: 18, paddingRight: 8, paddingVertical: 10 },
  text: { flex: 1, color: ink, fontSize: 15, lineHeight: 20, fontWeight: '600' }, close: { padding: 8 },
});
