import { StyleSheet, View } from 'react-native';

/** Reply-later indicator, overlaid in the existing underline slot below the contact's name. */
export function ReplyLaterMarker({ id, mode }) {
  return (
    <View
      testID={'reply-later-' + id}
      pointerEvents="none"
      importantForAccessibility="no"
      accessibilityElementsHidden
      style={[styles.dot, { backgroundColor: mode === 'dark' ? '#8EACE6' : '#5B7FC7' }]}
    />
  );
}

// Underline: bottom 3, height 3 (center 4.5). Center the 7px dot on the same line.
const styles = StyleSheet.create({
  dot: { position: 'absolute', bottom: 1, zIndex: 1, width: 7, height: 7, borderRadius: 3.5 },
});
