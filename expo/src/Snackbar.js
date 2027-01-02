import { useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut, makeMutable, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useTheme, tap } from './chatTheme';
import { GlassPill } from './GlassPill';
import { useKeyboardInset } from './useKeyboardInset';
import { swipeDismisses } from './appUpdate';
import { SNACKBAR_TIMING } from './snackbarTiming.js';

/** Measured height of the floating composer pill (ChatScreen keeps it current) so every snackbar clears it. */
export const composerLift = makeMutable(96);

/** Snackbar above keyboard + composer, or pinned at `top` (below the header) for header-triggered feedback: close tap, finger-tracking swipe dismiss, optional auto-hide. `action` ({ label, busyLabel, busy, onPress, accessibilityHint }) adds a high-contrast pill button. */
export function Snackbar({ testID = 'snackbar', text, onDismiss, durationMs = SNACKBAR_TIMING.defaultVisibleMs, showSpinner = false, top, onPress, action }) {
  const [, keyboard] = useKeyboardInset(), startY = useRef(0), dragY = useSharedValue(0), dir = top == null ? 1 : -1, pull = (e) => dir * (e.nativeEvent.pageY - startY.current), { tokens: { snackbar: colors }, styles: s } = useTheme(makeStyles);
  const insets = useSafeAreaInsets();
  const safeBottom = insets.bottom;
  const lift = useAnimatedStyle(() => ({ ...(top == null ? { bottom: Math.max(composerLift.value, safeBottom) + 8 + keyboard.value } : { top: Math.max(top, insets.top) }), transform: [{ translateY: dragY.value }] }));
  const release = (dy) => { if (swipeDismisses(dy)) onDismiss?.(); else dragY.value = withSpring(0); };
  const dismissRef = useRef(onDismiss), canDismiss = Boolean(onDismiss);
  useEffect(() => { dismissRef.current = onDismiss; }, [onDismiss]);
  // A parent re-render can replace the callback; keep the original deadline.
  useEffect(() => {
    dragY.value = 0;
    const t = text && canDismiss && durationMs != null ? setTimeout(() => dismissRef.current?.(), durationMs) : null;
    return () => clearTimeout(t);
  }, [text, canDismiss, durationMs, dragY]);
  if (!text) return null;
  // With an action button, the button owns the press; the bar itself only swipes/dismisses.
  const barPress = action ? undefined : onPress;
  return (
    <Animated.View testID={testID} entering={FadeIn.duration(SNACKBAR_TIMING.enterMs)} exiting={FadeOut.duration(SNACKBAR_TIMING.exitMs)} style={[s.wrap, lift, { left: 16 + insets.left, right: 16 + insets.right }]} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={(e) => { startY.current = e.nativeEvent.pageY; }} onResponderMove={(e) => { dragY.value = dir * Math.max(0, pull(e)); }} onResponderRelease={(e) => { const dy = pull(e); release(dy); if (barPress && Math.abs(dy) < 8) barPress(); }} onResponderTerminate={() => release(0)} accessible={barPress ? true : undefined} accessibilityRole={barPress ? 'button' : undefined} accessibilityLabel={barPress ? text : undefined} onAccessibilityTap={barPress}>
      <GlassPill style={s.bar}>
        {showSpinner ? <ActivityIndicator testID={`${testID}-spinner`} color={colors.text} /> : null}
        <View style={s.content}>
        <View style={[s.message, action && s.textWithAction]}><Text style={s.text}>{text}</Text></View>
        {action ? (
          <Pressable testID={`${testID}-action`} accessibilityRole="button" accessibilityLabel={action.busy ? action.busyLabel : action.label} accessibilityHint={action.accessibilityHint} accessibilityState={{ busy: !!action.busy, disabled: !!action.busy }} disabled={!!action.busy} onPress={action.onPress} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }} style={tap(s.action)}>
            <View style={s.actionInner}>
              <Text style={[s.actionText, action.busy && s.actionTextBusy]}>{action.busy ? action.busyLabel : action.label}</Text>
              {action.busy ? <ActivityIndicator testID={`${testID}-action-spinner`} size="small" color={colors.actionText} style={s.actionSpinner} /> : null}
            </View>
          </Pressable>
        ) : null}
        </View>
        <Pressable testID={`${testID}-close`} accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDismiss} style={tap(s.close)}><Feather name="x" size={18} color={colors.text} /></Pressable>
      </GlassPill>
    </Animated.View>
  );
}

const makeStyles = ({ tokens: { snackbar: c } }) => StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 30 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%', maxWidth: 480, borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden', paddingLeft: 18, paddingRight: 8, paddingVertical: 10 },
  content: { flex: 1, minWidth: 0, flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 6 },
  message: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  text: { color: c.text, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  textWithAction: { flexBasis: 120 },
  close: { width: 44, minHeight: 44, marginVertical: -6, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  action: { minHeight: 34, maxWidth: '100%', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 17, borderCurve: 'continuous', backgroundColor: c.actionBackground, alignItems: 'center', justifyContent: 'center' },
  actionInner: { alignItems: 'center', justifyContent: 'center', maxWidth: '100%' },
  actionText: { color: c.actionText, fontSize: 14, lineHeight: 18, fontWeight: '700', textAlign: 'center' },
  actionTextBusy: { opacity: 0 },
  actionSpinner: { position: 'absolute', transform: [{ scale: 0.8 }] },
});
