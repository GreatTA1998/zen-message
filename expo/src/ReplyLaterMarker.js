import { StyleSheet, View } from 'react-native';

const DOT_SIZE = 8;
const RING_SIZE = 2;
const BADGE_SIZE = DOT_SIZE + 2 * RING_SIZE;
const DIAGONAL = Math.SQRT1_2;

/** Center the badge on the avatar's circular edge, at the lower-left diagonal. */
function lowerLeftOffset(avatarSize) {
  const radius = avatarSize / 2;
  return radius * (1 - DIAGONAL) - BADGE_SIZE / 2;
}

/** "Will reply soon" presence badge, surrounded by a thin ring matching the surface beneath it. */
export function ReplyLaterMarker({ id, mode, avatarSize, ringColor }) {
  const offset = lowerLeftOffset(avatarSize);
  return (
    <View
      testID={'reply-later-' + id}
      pointerEvents="none"
      importantForAccessibility="no"
      accessibilityElementsHidden
      style={[styles.ring, { left: offset, bottom: offset, backgroundColor: ringColor }]}
    >
      <View style={[styles.dot, { backgroundColor: mode === 'dark' ? '#70BAFF' : '#007AFF' }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
    zIndex: 1,
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: BADGE_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
  },
});
