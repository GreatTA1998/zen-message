import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from './chatTheme';

/** Quiet line under my last message to someone who marked it "Will reply soon": the same small blue dot as the avatar marker, then the text. */
export function WillReplySoonLine({ id, text, flat = false }) {
  const { mode, styles } = useTheme(makeStyles);
  if (!text) return null;
  return (
    <View testID={'will-reply-soon-' + id} pointerEvents="none" style={[styles.row, { alignSelf: flat ? 'flex-start' : 'flex-end' }]}>
      <View style={[styles.dot, { backgroundColor: styles.replyDot.backgroundColor }]} />
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const makeStyles = ({ quiet, tokens: tk }) => StyleSheet.create({
  replyDot: { backgroundColor: tk.badge.reply },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { color: quiet, fontSize: 13, lineHeight: 17 },
});
