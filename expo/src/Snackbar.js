import { useEffect, useLayoutEffect, useRef } from 'react';
import { setUpdateBannerHeight, useUpdateBannerHeight } from './updateBannerSpace';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Animated, { FadeIn, FadeOut, makeMutable, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useTheme, tap } from './chatTheme';
import { GlassPill } from './GlassPill';
import { useKeyboardInset } from './useKeyboardInset';
import { UPDATE_NOTICE_MS, swipeDismisses } from './appUpdate';

/** Measured height of the floating composer pill (ChatScreen keeps it current) so every snackbar clears it. */
export const composerLift = makeMutable(96);

/** Snackbar above keyboard + composer, or pinned at `top` (below the header) for header-triggered feedback: close tap, finger-tracking swipe dismiss, optional auto-hide. `action` ({ label, busyLabel, busy, onPress, accessibilityHint }) adds a high-contrast pill button. */
export function Snackbar({ testID = 'snackbar', text, onDismiss, durationMs = UPDATE_NOTICE_MS, showSpinner = false, top, onPress, action, reserveSpace = false }) {
  const [, keyboard] = useKeyboardInset(), startY = useRef(0), dragY = useSharedValue(0), dir = top == null ? 1 : -1, pull = (e) => dir * (e.nativeEvent.pageY - startY.current), { ink, paper, faint, styles: s } = useTheme(makeStyles);
  const updateHeight = useUpdateBannerHeight();
  const otherUpdate = !reserveSpace && updateHeight ? updateHeight + 8 : 0;
  const measuredHeight = useRef(0);
  useLayoutEffect(() => {
    if (!reserveSpace || !text) return undefined;
    setUpdateBannerHeight(measuredHeight.current || 50);
    return () => setUpdateBannerHeight(0);
  }, [reserveSpace, Boolean(text)]);
  const lift = useAnimatedStyle(() => ({ ...(top == null ? { bottom: composerLift.value + 8 + keyboard.value + otherUpdate } : { top }), transform: [{ translateY: dragY.value }] }));
  const release = (dy) => { if (swipeDismisses(dy)) onDismiss?.(); else dragY.value = withSpring(0); };
  useEffect(() => {
    dragY.value = 0;
    const t = text && onDismiss && durationMs != null ? setTimeout(onDismiss, durationMs) : null;
    return () => clearTimeout(t);
  }, [text, onDismiss, durationMs, dragY]);
  if (!text) return null;
  // With an action button, the button owns the press; the bar itself only swipes/dismisses.
  const barPress = action ? undefined : onPress;
  return (
    <Animated.View testID={testID} entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={[s.wrap, lift]} onLayout={reserveSpace ? (e) => { measuredHeight.current = Math.ceil(e.nativeEvent.layout.height); if (measuredHeight.current > 0) setUpdateBannerHeight(measuredHeight.current); } : undefined} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={(e) => { startY.current = e.nativeEvent.pageY; }} onResponderMove={(e) => { dragY.value = dir * Math.max(0, pull(e)); }} onResponderRelease={(e) => { const dy = pull(e); release(dy); if (barPress && Math.abs(dy) < 8) barPress(); }} onResponderTerminate={() => release(0)} accessible={barPress ? true : undefined} accessibilityRole={barPress ? 'button' : undefined} accessibilityLabel={barPress ? text : undefined} onAccessibilityTap={barPress}>
      <GlassPill style={[s.bar, action && s.barAction]}>
        {showSpinner ? <ActivityIndicator testID={`${testID}-spinner`} color={ink} /> : null}
        <Text style={s.text} numberOfLines={action ? 1 : undefined}>{text}</Text>
        {action ? (
          <Pressable testID={`${testID}-action`} accessibilityRole="button" accessibilityLabel={action.busy ? action.busyLabel : action.label} accessibilityHint={action.accessibilityHint} accessibilityState={{ busy: !!action.busy, disabled: !!action.busy }} disabled={!!action.busy} onPress={action.onPress} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }} style={tap(s.action)}>
            <View style={s.actionInner}>
              <Text style={[s.actionText, action.busy && s.actionTextBusy]} numberOfLines={1}>{action.busy ? action.busyLabel : action.label}</Text>
              {action.busy ? <ActivityIndicator testID={`${testID}-action-spinner`} size="small" color={paper} style={s.actionSpinner} /> : null}
            </View>
          </Pressable>
        ) : null}
        <Pressable testID={`${testID}-close`} accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDismiss} hitSlop={10} style={tap(s.close)}><Feather name="x" size={16} color={faint} /></Pressable>
      </GlassPill>
    </Animated.View>
  );
}

const makeStyles = ({ ink, paper }) => StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 30 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%', maxWidth: 480, borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden', paddingLeft: 18, paddingRight: 8, paddingVertical: 10 },
  barAction: { paddingVertical: 7, paddingRight: 4 },
  text: { flex: 1, color: ink, fontSize: 15, lineHeight: 20, fontWeight: '600' }, close: { padding: 8 },
  action: { minHeight: 34, paddingHorizontal: 14, borderRadius: 17, borderCurve: 'continuous', backgroundColor: ink, alignItems: 'center', justifyContent: 'center' },
  actionInner: { alignItems: 'center', justifyContent: 'center' },
  actionText: { color: paper, fontSize: 14, lineHeight: 18, fontWeight: '700' },
  actionTextBusy: { opacity: 0 },
  actionSpinner: { position: 'absolute', transform: [{ scale: 0.8 }] },
});
