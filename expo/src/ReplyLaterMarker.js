import { StyleSheet, View } from 'react-native';

// Extra space below every contact while any contact is marked, so names and selected underlines stay aligned.
export const replyLaterContactStyle = { paddingBottom: 20 };

/** Reply-later indicator, centered below the contact's name. */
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

const styles = StyleSheet.create({
  dot: { position: 'absolute', bottom: 10, width: 7, height: 7, borderRadius: 3.5 },
});
