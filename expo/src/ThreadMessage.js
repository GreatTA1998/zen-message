import { useContext, useRef } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { bubbleColors, linkParts, maskText, messageBubbleParts } from './messageBubble';
import { Redact, web, photoMaxWidth, useTheme, tap } from './chatTheme';
import { useMediaUri } from './useMediaUri';
import { ReplyTrigger } from './RecursiveMessage';
import { ReactionPills } from './ReactionBar';
import { tick } from './feedback';
import { AudioFileBubble } from './AudioFileBubble';
import { FileAttachmentBubble } from './FileAttachmentBubble';
import { storedAttachmentKind } from './attachments';
import { WillReplySoonLine } from './WillReplySoonLine';

/** Same view at every depth: a root in the chat list or a nested inline reply, with centered time-jump divider, frosted glass bubble, reaction pills, tap-to-collapse replies, and long-press/right-click hold menu. */
export function ThreadMessage({ message, myUid = '', timeDivider = null, onRetry, onOpenPhoto, who, onLongPress, onToggleReaction, onToggleCollapse, collapsed = false, replyCount = 0, flat = false, thread = null, willReplySoon = '' }) {
  const incoming = message.direction === 'in', { styles } = useTheme(makeStyles);
  const parts = messageBubbleParts(message);
  if (parts.length === 0) return null;
  const status = message._out ? <Text pointerEvents="none" testID={`outbox-${message.id}`} style={[styles.menuTextQuiet, { alignSelf: flat ? 'flex-start' : 'flex-end' }]}>{message.failed || message.status === 'failed' ? 'Not sent · Tap to retry' : message.status === 'queued' ? 'Queued' : 'Sending…'}</Text> : null;
  const showTrigger = Boolean((collapsed && replyCount > 0) || message.speaker);

  return (
    <View style={[styles.messageStack, incoming && !flat && styles.messageStackIn, flat && styles.stackFlat, message._out && { opacity: 0.72 }]}>
      {timeDivider && !flat ? (
        <View pointerEvents="none" testID={'time-divider-' + message.id} style={styles.dividerPill}>
          <Text style={styles.dividerText}><Text style={styles.dividerDay}>{timeDivider.day}</Text>{' '}{timeDivider.time}</Text>
        </View>
      ) : null}
      {parts.map((kind, i) => {
        const bubble = kind === 'text' ? (
          <TextBubble key={`${message.id}-text`} message={message} incoming={incoming} flat={flat} onLongPress={onLongPress} onToggleCollapse={onToggleCollapse} />
        ) : kind === 'file' ? (
          storedAttachmentKind(message.file) === 'audio'
            ? <AudioFileBubble key={`${message.id}-file`} id={message.id} file={message.file} incoming={incoming} flat={flat} onLongPress={onLongPress} />
            : <FileAttachmentBubble key={`${message.id}-file`} id={message.id} file={message.file} incoming={incoming} flat={flat} onLongPress={onLongPress} />
        ) : (
          <MediaBubble key={`${message.id}-${kind}`} kind={kind} uri={kind === 'sticker' ? message.sticker : message.photo} incoming={incoming} flat={flat} onOpenPhoto={onOpenPhoto} onLongPress={onLongPress} />
        );
        // The reaction pills live in the last bubble's own shrink-wrapped anchor, so they sit on that bubble's bottom-right corner (incoming and outgoing alike).
        if (i !== parts.length - 1 || message._out) return bubble;
        return (
          <View key={`${message.id}-reacted`} style={[styles.reactionAnchor, incoming || flat ? styles.anchorStart : styles.anchorEnd]}>
            {bubble}
            <ReactionPills
              reactions={message.reactions}
              myUid={myUid}
              incoming={incoming}
              flat={flat}
              onToggle={onToggleReaction ? (value) => onToggleReaction(message.id, value) : undefined}
            />
          </View>
        );
      })}
      {message.failed ? <Pressable accessibilityRole="button" accessibilityLabel="Retry send" onPress={onRetry} hitSlop={12} style={tap()}>{status}</Pressable> : status}
      <WillReplySoonLine id={message.id} text={willReplySoon} flat={flat} />
      {showTrigger ? <ReplyTrigger messageId={message.id} replyCount={collapsed ? replyCount : 0} speaker={message.speaker ? who?.(message) : null} onOpen={onToggleCollapse} style={{ alignSelf: incoming || flat ? 'flex-start' : 'flex-end' }} /> : null}
      {thread}
    </View>
  );
}

function measureAndOpen(ref, onLongPress) {
  if (!onLongPress) return;
  const now = Date.now();
  if (ref.holdOpenedAt && now - ref.holdOpenedAt < 600) return;
  ref.holdOpenedAt = now;
  tick('Medium');
  if (ref.current?.measureInWindow) {
    ref.current.measureInWindow((x, y, width, height) => onLongPress({ x, y, width, height }));
  } else if (web && ref.current?.getBoundingClientRect) {
    const r = ref.current.getBoundingClientRect();
    onLongPress({ x: r.left, y: r.top, width: r.width, height: r.height });
  }
}

function TextBubble({ message, incoming, flat, onLongPress, onToggleCollapse }) {
  const ref = useRef(null);
  const { mode, styles } = useTheme(makeStyles);
  const { fill, text, link } = bubbleColors(incoming, mode);
  const redact = useContext(Redact);
  const handleTap = (e) => {
    if (!onToggleCollapse) return;
    if (web && e?.target?.closest?.('a')) return;
    const now = Date.now();
    if (ref.holdOpenedAt && now - ref.holdOpenedAt < 650) return;
    if (ref.tapAt && now - ref.tapAt < 350) return;
    ref.tapAt = now;
    onToggleCollapse();
  };
  const webCtx = web && onLongPress ? {
    onContextMenu: (e) => {
      e.preventDefault();
      measureAndOpen(ref, onLongPress);
    },
  } : undefined;
  const openLink = (url) => Linking.openURL(url).catch(() => {});
  return (
    <Pressable
      ref={ref}
      testID={incoming ? 'bubble-in' : 'bubble-out'}
      delayLongPress={320}
      onPress={onToggleCollapse ? handleTap : undefined}
      onLongPress={onLongPress ? () => measureAndOpen(ref, onLongPress) : undefined}
      style={({ pressed }) => [
        styles.bubble,
        { backgroundColor: fill },
        incoming && !flat && styles.bubbleIn,
        flat && styles.bubbleFlat,
        pressed && (onLongPress || onToggleCollapse) && { opacity: 0.92, transform: [{ scale: 0.985 }] },
      ]}
      {...webCtx}
    >
      {!flat ? (
        <View pointerEvents="none" testID={incoming ? 'tail-in' : 'tail-own'} style={[styles.tail, incoming ? styles.tailIn : styles.tailOut]}>
          <View style={[styles.tailFill, { borderBottomColor: fill }]} />
        </View>
      ) : null}
      {redact ? (
        <Text testID="masked-text" style={[styles.bubbleText, styles.masked, text && { color: text }]}>{maskText(message.body)}</Text>
      ) : (
        <Text style={[styles.bubbleText, web && styles.noSelect, text && { color: text }]}>
          {linkParts(message.body).map((p, i) =>
            p.url ? (
              web ? (
                <Text key={i} href={p.url} hrefAttrs={{ target: '_blank', rel: 'noopener noreferrer' }} style={[styles.link, link && { color: link }]}>{p.text}</Text>
              ) : (
                <Text key={i} onPress={() => openLink(p.url)} style={[styles.link, link && { color: link }]}>{p.text}</Text>
              )
            ) : p.text
          )}
        </Text>
      )}
    </Pressable>
  );
}

function MediaBubble({ kind, uri: stored, incoming, flat, onOpenPhoto, onLongPress }) {
  const ref = useRef(null);
  const sticker = kind === 'sticker';
  const uri = useMediaUri(stored), { faint, styles } = useTheme(makeStyles), redact = useContext(Redact);
  const webCtx = web && onLongPress ? {
    onContextMenu: (e) => {
      e.preventDefault();
      measureAndOpen(ref, onLongPress);
    },
  } : undefined;
  return (
    <Pressable
      ref={ref}
      testID={incoming ? `${kind}-in` : `${kind}-out`}
      accessibilityRole="button"
      accessibilityLabel={sticker ? 'View drawing' : 'View photo'}
      delayLongPress={320}
      onPress={() => { if (uri) onOpenPhoto?.(uri, sticker ? stored : null, stored); }}
      onLongPress={onLongPress ? () => measureAndOpen(ref, onLongPress) : undefined}
      style={tap(styles.mediaBubble, sticker && styles.stickerBubble, !incoming && !flat && styles.mediaBubbleOut)}
      {...webCtx}
    >
      {redact ? null : uri ? <Image source={{ uri }} resizeMode={sticker ? 'contain' : 'cover'} style={styles.mediaImage} /> : <ActivityIndicator testID="media-loading" style={styles.mediaImage} color={faint} />}
    </Pressable>
  );
}

/** Bubbles may grow to the full row width, edge to edge with the screen (0pt side gap, like YouTube feed cards); short messages stay compact. */
export const BUBBLE_EDGE_INSET = 0;

const makeStyles = ({ ink, quiet, bubble, link, mode }) => StyleSheet.create({
  reactionAnchor: { maxWidth: '100%' }, anchorStart: { alignSelf: 'flex-start' }, anchorEnd: { alignSelf: 'flex-end' },
  messageStack: { gap: 6, alignSelf: 'stretch', paddingHorizontal: BUBBLE_EDGE_INSET },
  stackFlat: { marginTop: 0, gap: 6, paddingHorizontal: 0 },
  messageStackIn: { marginTop: 6 },
  dividerPill: { alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14, borderCurve: 'continuous', marginVertical: 6, backgroundColor: mode === 'dark' ? 'rgba(26,31,43,0.68)' : 'rgba(255,255,255,0.64)', boxShadow: mode === 'dark' ? '0 0 0 0.5px rgba(255,255,255,0.12)' : '0 0 0 0.5px rgba(255,255,255,0.72), 0 1px 4px rgba(0,0,0,0.04)', ...(web && { backdropFilter: 'blur(12px)' }) },
  dividerText: { color: mode === 'dark' ? '#C9D0DC' : '#4A4A4F', fontSize: 11, lineHeight: 15, fontVariant: ['tabular-nums'] },
  dividerDay: { color: mode === 'dark' ? '#F2F4F8' : '#2C2C2E', fontWeight: '600' },
  menuTextQuiet: { color: quiet, fontSize: 13, lineHeight: 17, paddingHorizontal: 16 },
  mediaBubble: { width: photoMaxWidth, maxWidth: '100%', aspectRatio: 4 / 3, borderRadius: 16, overflow: 'hidden', backgroundColor: bubble },
  stickerBubble: { width: 148, height: 148, aspectRatio: 1, backgroundColor: '#fff' },
  mediaBubbleOut: { alignSelf: 'flex-end' },
  mediaImage: { width: '100%', height: '100%' },
  bubble: { alignSelf: 'flex-end', maxWidth: '100%', borderRadius: 24, paddingHorizontal: 16, paddingVertical: 10, marginBottom: 4, ...(web && { backdropFilter: 'blur(14px)' }) },
  bubbleIn: { alignSelf: 'flex-start', marginTop: 10, marginBottom: 0 },
  bubbleFlat: { alignSelf: 'flex-start', marginTop: 0, marginBottom: 0 },
  tail: { position: 'absolute', width: 24, height: 20 },
  tailIn: { left: 20, top: -13 },
  tailOut: { right: 20, bottom: -13, transform: [{ rotate: '180deg' }] },
  tailFill: { position: 'absolute', left: 0, top: 0, width: 0, height: 0, borderRightWidth: 16, borderBottomWidth: 13, borderRightColor: 'transparent' },
  bubbleText: { color: ink, fontSize: 16, lineHeight: 21, padding: 0, wordBreak: 'break-word' },
  noSelect: { userSelect: 'none' },
  /** Bug-report mask: password-style dots in the quiet colour (sized so a masked line wraps like the real text). */
  link: { color: link },
  masked: { color: quiet, fontSize: 12, letterSpacing: 0.5 },
});
