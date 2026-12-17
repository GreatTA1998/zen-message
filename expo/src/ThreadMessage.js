import { useContext, useRef } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { bubbleTone, linkParts, maskText, messageBubbleParts } from './messageBubble';
import { Redact, web, photoMaxWidth, useTheme, tap } from './chatTheme';
import { useMediaUri } from './useMediaUri';
import { ReplyTrigger } from './RecursiveMessage';

/** Same view at every depth: a root in the chat list or a reply in a popover, each with its own reply trigger. */
export function ThreadMessage({ message, onRetry, onOpenPhoto, replies, who, onReplies, onMore, flat = false, lifted = false }) {
  const incoming = message.direction === 'in', { styles } = useTheme(makeStyles), box = useRef(null), again = (fn) => box.current?.measureInWindow((x, y, width, height) => fn({ x, y, width, height }));
  const source = (cb) => (t) => again((a) => cb({ ...a, tx: t.x, tw: t.width, ty: t.y, th: t.height }, again, incoming));
  const parts = messageBubbleParts(message);
  if (parts.length === 0) return null;
  const status = message._out ? <Text testID={`outbox-${message.id}`} style={[styles.menuTextQuiet, { alignSelf: 'flex-end' }]}>{message.failed || message.status === 'failed' ? 'Not sent · Tap to retry' : message.status === 'queued' ? 'Queued' : 'Sending…'}</Text> : null;

  return (
    <View ref={box} style={[styles.messageStack, incoming ? styles.messageStackIn : styles.messageStackOut, flat && styles.stackFlat, lifted && styles.stackLifted, message._out && { opacity: 0.72 }]}>
      {parts.map((kind) =>
        kind === 'text' ? (
          <TextBubble key={`${message.id}-text`} message={message} incoming={incoming} flat={flat} />
        ) : (
          <MediaBubble key={`${message.id}-${kind}`} kind={kind} uri={kind === 'sticker' ? message.sticker : message.photo} incoming={incoming} onOpenPhoto={onOpenPhoto} flat={flat} />
        )
      )}
      {message.failed ? <Pressable accessibilityRole="button" accessibilityLabel="Retry send" onPress={onRetry} hitSlop={12} style={tap()}>{status}</Pressable> : status}
      {onReplies ? <ReplyTrigger messageId={message.id} at={message.createdAt} replies={replies} who={who} speaker={message.speaker ? who?.(message) : null} onOpen={source(onReplies)} onMore={onMore && source(onMore)} style={{ alignSelf: incoming ? 'flex-start' : 'flex-end' }} /> : null}
    </View>
  );
}

function TextBubble({ message, incoming, flat }) {
  const tone = bubbleTone(message.intent);
  const zen = tone === 'zen', { bubble, zen: zenFill, scheduled, styles } = useTheme(makeStyles);
  const fill = zen ? zenFill : tone === 'scheduled' ? scheduled : bubble, redact = useContext(Redact);
  return (
    <View testID={incoming ? 'bubble-in' : 'bubble-out'} style={[styles.bubble, incoming ? styles.bubbleIn : styles.bubbleOut, zen && styles.bubbleZen, tone === 'scheduled' && styles.bubbleScheduled, flat && styles.bubbleFlat]}>
      {flat ? null : <View pointerEvents="none" testID={incoming ? 'tail-in' : 'tail-own'} style={[styles.tail, incoming ? styles.tailIn : styles.tailOut]}>
        <View style={[styles.tailFill, { borderBottomColor: fill }]} />
        <View style={[styles.tailJoin, { backgroundColor: fill }]} />
      </View>}
      {redact ? <Text testID="masked-text" style={[styles.bubbleText, styles.masked]}>{maskText(message.body)}</Text> : <>{web ? <Text style={styles.bubbleText}>{linkParts(message.body).map((p, i) => p.url ? <Text key={i} href={p.url} hrefAttrs={{ target: '_blank', rel: 'noopener noreferrer' }} style={styles.link}>{p.text}</Text> : p.text)}</Text> : <TextInput key={message.body} editable={false} multiline scrollEnabled={false} showSoftInputOnFocus={false} dataDetectorTypes="link" value={message.body} style={styles.bubbleText} />}</>}
    </View>
  );
}

function MediaBubble({ kind, uri: stored, incoming, onOpenPhoto, flat }) {
  const sticker = kind === 'sticker';
  const uri = useMediaUri(stored), { faint, styles } = useTheme(makeStyles), redact = useContext(Redact);
  return (
    <Pressable testID={incoming ? `${kind}-in` : `${kind}-out`} accessibilityRole="button" accessibilityLabel={sticker ? 'View drawing' : 'View photo'} onPress={() => { if (uri) onOpenPhoto?.(uri); }} style={tap(styles.mediaBubble, sticker && styles.stickerBubble, incoming ? styles.mediaBubbleIn : styles.mediaBubbleOut, flat && styles.mediaFlat)}>
      {redact ? null : uri ? <Image testID={sticker ? 'bubble-sticker' : 'bubble-photo'} source={{ uri }} resizeMode={sticker ? 'contain' : 'cover'} style={styles.mediaImage} /> : <ActivityIndicator testID="media-loading" style={styles.mediaImage} color={faint} />}
    </Pressable>
  );
}

const makeStyles = ({ ink, quiet, bubble, scheduled, zen }) => StyleSheet.create({
  messageStack: { gap: 6, alignSelf: 'stretch' },
  stackFlat: { marginTop: 0, marginLeft: 0, marginRight: 0, gap: 4 }, stackLifted: { marginTop: 0, marginLeft: 0, marginRight: 0 },
  bubbleFlat: { alignSelf: 'stretch', maxWidth: '100%', marginTop: 0, marginBottom: 0, borderRadius: 16, borderTopLeftRadius: 16, borderBottomRightRadius: 16 },
  mediaFlat: { alignSelf: 'stretch', width: '100%', maxWidth: '100%' },
  messageStackIn: { marginRight: 28, marginTop: 10 },
  messageStackOut: { marginLeft: 28 },
  menuTextQuiet: { color: quiet, fontSize: 13, lineHeight: 17 },
  mediaBubble: { width: photoMaxWidth, maxWidth: '84%', aspectRatio: 4 / 3, borderRadius: 16, overflow: 'hidden', backgroundColor: bubble },
  stickerBubble: { width: 148, height: 148, aspectRatio: 1, backgroundColor: '#fff' },
  mediaBubbleIn: { alignSelf: 'flex-start' },
  mediaBubbleOut: { alignSelf: 'flex-end' },
  mediaImage: { width: '100%', height: '100%' },
  bubble: { alignSelf: 'flex-end', borderRadius: 18, backgroundColor: bubble, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 4 },
  bubbleOut: { borderBottomRightRadius: 2 },
  bubbleIn: { alignSelf: 'flex-start', marginTop: 10, marginBottom: 0, borderTopLeftRadius: 2 },
  bubbleZen: { backgroundColor: zen },
  bubbleScheduled: { backgroundColor: scheduled },
  tail: { position: 'absolute', width: 24, height: 20 },
  tailIn: { left: 0, top: -12 },
  tailOut: { right: 0, bottom: -12, transform: [{ rotate: '180deg' }] },
  tailFill: { position: 'absolute', left: 0, top: 0, width: 0, height: 0, borderRightWidth: 16, borderBottomWidth: 13, borderRightColor: 'transparent' },
  tailJoin: { position: 'absolute', left: 0, top: 11, width: 16, height: 8 },
  bubbleText: { color: ink, fontSize: 17, lineHeight: 22, padding: 0 },
  /** Bug-report mask: password-style dots in the quiet colour (sized so a masked line wraps like the real text). */
  link: { textDecorationLine: 'underline' },
  masked: { color: quiet, fontSize: 12, letterSpacing: 0.5 },
});
