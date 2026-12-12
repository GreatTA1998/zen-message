import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { bubbleTone, messageBubbleParts } from './messageBubble';
import { web, photoMaxWidth, useTheme, tap } from './chatTheme';
import { useMediaUri } from './useMediaUri';

export function ThreadMessage({ message, onRetry, onOpenPhoto }) {
  const incoming = message.direction === 'in', { styles } = useTheme(makeStyles);
  const parts = messageBubbleParts(message);
  if (parts.length === 0) return null;
  const status = message._out ? <Text testID={`outbox-${message.id}`} style={[styles.menuTextQuiet, { alignSelf: 'flex-end' }]}>{message.failed || message.status === 'failed' ? 'Not sent · Tap to retry' : message.status === 'queued' ? 'Queued' : 'Sending…'}</Text> : null;

  return (
    <View style={[styles.messageStack, incoming ? styles.messageStackIn : styles.messageStackOut, message._out && { opacity: 0.72 }]}>
      {parts.map((kind) =>
        kind === 'text' ? (
          <TextBubble key={`${message.id}-text`} message={message} incoming={incoming} />
        ) : (
          <MediaBubble key={`${message.id}-${kind}`} kind={kind} uri={kind === 'sticker' ? message.sticker : message.photo} incoming={incoming} onOpenPhoto={onOpenPhoto} />
        )
      )}
      {message.failed ? <Pressable accessibilityRole="button" accessibilityLabel="Retry send" onPress={onRetry} hitSlop={12} style={tap()}>{status}</Pressable> : status}
    </View>
  );
}

function TextBubble({ message, incoming }) {
  const tone = bubbleTone(message.intent);
  const zen = tone === 'zen', { paper, zen: zenFill, styles } = useTheme(makeStyles);
  const fill = zen ? zenFill : paper;
  return (
    <View testID={incoming ? 'bubble-in' : 'bubble-out'} style={[styles.bubble, incoming ? styles.bubbleIn : styles.bubbleOut, zen && styles.bubbleZen, tone === 'scheduled' && styles.bubbleScheduled, web && styles.bubbleRead]}>
      <View pointerEvents="none" testID={incoming ? 'tail-in' : 'tail-own'} style={[styles.tail, incoming ? styles.tailIn : styles.tailOut]}>
        <View style={styles.tailStem} />
        <View style={[styles.tailFill, { borderBottomColor: fill }]} />
        <View style={[styles.tailJoin, { backgroundColor: fill }]} />
        <View style={styles.tailClip}><View style={styles.tailEdge} /></View>
      </View>
      {web ? <Text style={styles.bubbleText}>{message.body}</Text> : <TextInput editable={false} multiline scrollEnabled={false} showSoftInputOnFocus={false} value={message.body} style={styles.bubbleText} />}
    </View>
  );
}

function MediaBubble({ kind, uri: stored, incoming, onOpenPhoto }) {
  const sticker = kind === 'sticker';
  const uri = useMediaUri(stored), { faint, styles } = useTheme(makeStyles);
  return (
    <Pressable testID={incoming ? `${kind}-in` : `${kind}-out`} accessibilityRole="button" accessibilityLabel={sticker ? 'View drawing' : 'View photo'} onPress={() => { if (uri) onOpenPhoto?.(uri); }} style={tap(styles.mediaBubble, sticker && styles.stickerBubble, incoming ? styles.mediaBubbleIn : styles.mediaBubbleOut)}>
      {uri ? <Image testID={sticker ? 'bubble-sticker' : 'bubble-photo'} source={{ uri }} resizeMode={sticker ? 'contain' : 'cover'} style={styles.mediaImage} /> : <ActivityIndicator testID="media-loading" style={styles.mediaImage} color={faint} />}
    </Pressable>
  );
}

const makeStyles = ({ ink, paper, quiet, well, edge, zen, zenLine }) => StyleSheet.create({
  messageStack: { gap: 6, maxWidth: '100%' },
  messageStackIn: { alignSelf: 'flex-start', marginTop: 10 },
  messageStackOut: { alignSelf: 'flex-end' },
  menuTextQuiet: { color: quiet, fontSize: 13, lineHeight: 17 },
  mediaBubble: { width: photoMaxWidth, maxWidth: '84%', aspectRatio: 4 / 3, borderRadius: 16, overflow: 'hidden', backgroundColor: well, borderWidth: 1, borderColor: edge },
  stickerBubble: { width: 148, height: 148, aspectRatio: 1, backgroundColor: '#fff', borderWidth: 0 },
  mediaBubbleIn: { alignSelf: 'flex-start' },
  mediaBubbleOut: { alignSelf: 'flex-end' },
  mediaImage: { width: '100%', height: '100%' },
  bubble: { alignSelf: 'flex-end', maxWidth: '84%', borderWidth: 1, borderColor: ink, borderRadius: 18, backgroundColor: paper, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 4 },
  bubbleOut: { borderBottomRightRadius: 2 },
  bubbleIn: { alignSelf: 'flex-start', maxWidth: '78%', marginTop: 10, marginBottom: 0, borderTopLeftRadius: 2 },
  bubbleZen: { backgroundColor: zen, borderColor: zenLine },
  bubbleScheduled: { borderStyle: 'dashed' },
  bubbleRead: { maxWidth: 'min(560px, 100%)' },
  tail: { position: 'absolute', width: 24, height: 20 },
  tailIn: { left: -1, top: -12 },
  tailOut: { right: -1, bottom: -12, transform: [{ rotate: '180deg' }] },
  tailStem: { position: 'absolute', left: 0, top: 0, width: 1, height: 14, backgroundColor: ink },
  tailFill: { position: 'absolute', left: 1, top: 0, width: 0, height: 0, borderRightWidth: 16, borderBottomWidth: 13, borderRightColor: 'transparent', borderBottomColor: paper },
  tailJoin: { position: 'absolute', left: 1, top: 11, width: 16, height: 8, backgroundColor: paper },
  tailClip: { position: 'absolute', left: 0, top: 0, width: 24, height: 12, overflow: 'hidden' },
  tailEdge: { position: 'absolute', left: 0, top: 0, width: 28, height: 1, backgroundColor: ink, transformOrigin: 'left center', transform: [{ rotate: '36deg' }] },
  bubbleText: { color: ink, fontSize: 17, lineHeight: 22, padding: 0 },
});