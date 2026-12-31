import { StyleSheet, View } from 'react-native';

export const INDICATOR_HEIGHT = 12;
const DOT_SIZE = 8;

/** Mark-as-unread indicator, centered in the shared indicator slot below the contact's name. */
export function ReplyLaterMarker({ id, mode }) {
  return (
    <View
      testID={'reply-later-' + id}
      pointerEvents="none"
      importantForAccessibility="no"
      accessibilityElementsHidden
      style={[styles.dot, { backgroundColor: mode === 'dark' ? '#70BAFF' : '#007AFF' }]}
    />
  );
}

const styles = StyleSheet.create({
  dot: {
    position: 'absolute',
    top: (INDICATOR_HEIGHT - DOT_SIZE) / 2,
    left: '50%',
    marginLeft: -DOT_SIZE / 2,
    zIndex: 1,
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
  },
});
