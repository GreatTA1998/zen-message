import { useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from './chatTheme';
import { useKeyboardInset } from './useKeyboardInset';
import { UPDATE_NOTICE_MS, snackbarBottom, swipeDismisses } from './appUpdate';

/** Bottom snackbar: close tap, swipe-down dismiss, optional auto-hide, above keyboard/composer. */
export function Snackbar({ testID = 'snackbar', text, onDismiss, durationMs = UPDATE_NOTICE_MS, showSpinner = false }) {
  const keyboard = useKeyboardInset(), startY = useRef(0), { paper, styles: s } = useTheme(makeStyles);
  useEffect(() => {
    if (!text || !onDismiss || durationMs == null) return undefined;
    const t = setTimeout(onDismiss, durationMs);
    return () => clearTimeout(t);
  }, [text, onDismiss, durationMs]);
  if (!text) return null;
  return (
    <View testID={testID} style={[s.wrap, { bottom: snackbarBottom(keyboard) }]} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={(e) => { startY.current = e.nativeEvent.pageY; }} onResponderRelease={(e) => { if (swipeDismisses(e.nativeEvent.pageY - startY.current)) onDismiss?.(); }}>
      <View style={s.bar}>
        {showSpinner ? <ActivityIndicator testID={`${testID}-spinner`} color={paper} /> : null}
        <Text style={s.text}>{text}</Text>
        <Pressable testID={`${testID}-close`} accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDismiss} hitSlop={10} style={s.close}><Text style={s.x}>×</Text></Pressable>
      </View>
    </View>
  );
}

const makeStyles = ({ ink, paper }) => StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 30 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%', maxWidth: 480, backgroundColor: ink, paddingLeft: 16, paddingRight: 6, paddingVertical: 12 },
  text: { flex: 1, color: paper, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  close: { paddingHorizontal: 8, paddingVertical: 4 }, x: { color: paper, fontSize: 22, lineHeight: 24, fontWeight: '600' },
});
