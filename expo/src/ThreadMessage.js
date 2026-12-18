import { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { bubbleTone, linkParts, maskText, messageBubbleParts } from './messageBubble';
import { Redact, web, photoMaxWidth, useTheme, tap } from './chatTheme';
import { ChatSceneContext } from './chatScenes';
import { useMediaUri } from './useMediaUri';
import { ReplyTrigger } from './RecursiveMessage';
import { tick } from './feedback';
import Svg, { G, Path } from 'react-native-svg';

/** Same view at every depth: a root in the chat list or a reply in a popover, with centered time-jump divider, frosted glass bubble, and long-press/right-click context menu. */
export function ThreadMessage({ message, timeDivider = null, onRetry, onOpenPhoto, replies, who, onReplies, onLongPress, flat = false, thread = null, dim = false, outside = false }) {
  const incoming = message.direction === 'in', { styles } = useTheme(makeStyles);
  const parts = messageBubbleParts(message);
  if (parts.length === 0) return null;
  const status = message._out ? <Text pointerEvents="none" testID={`outbox-${message.id}`} style={[styles.menuTextQuiet, { alignSelf: 'flex-end' }]}>{message.failed || message.status === 'failed' ? 'Not sent · Tap to retry' : message.status === 'queued' ? 'Queued' : 'Sending…'}</Text> : null;
  const canHold = Boolean(onLongPress) && !thread && !outside;

  return (
    <View pointerEvents={outside ? 'none' : thread || flat ? 'box-none' : undefined} style={[styles.messageStack, incoming && styles.messageStackIn, flat && styles.stackFlat, message._out && { opacity: 0.72 }, thread && styles.open, dim && styles.dim]}>
      {timeDivider && !flat ? (
        <View pointerEvents="none" testID={'time-divider-' + message.id} style={styles.dividerPill}>
          <Text style={styles.dividerText}><Text style={styles.dividerDay}>{timeDivider.day}</Text>{' '}{timeDivider.time}</Text>
        </View>
      ) : null}
      {parts.map((kind) =>
        kind === 'text' ? (
          <TextBubble key={`${message.id}-text`} message={message} incoming={incoming} open={Boolean(thread)} onLongPress={canHold ? onLongPress : undefined} />
        ) : (
          <MediaBubble key={`${message.id}-${kind}`} kind={kind} uri={kind === 'sticker' ? message.sticker : message.photo} incoming={incoming} onOpenPhoto={onOpenPhoto} onLongPress={canHold ? onLongPress : undefined} pass={Boolean(thread)} />
        )
      )}
      {message.failed ? <Pressable accessibilityRole="button" accessibilityLabel="Retry send" onPress={onRetry} hitSlop={12} style={tap()}>{status}</Pressable> : status}
      {onReplies && !thread ? <ReplyTrigger messageId={message.id} replies={replies} who={who} speaker={message.speaker ? who?.(message) : null} onOpen={onReplies} style={{ alignSelf: incoming ? 'flex-start' : 'flex-end' }} /> : null}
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

function TextBubble({ message, incoming, open, onLongPress }) {
  const ref = useRef(null);
  const [size, setSize] = useState(null);
  const scene = useContext(ChatSceneContext);
  const tone = bubbleTone(message.intent);
  const { mode, styles } = useTheme(makeStyles);
  const inFill = mode === 'dark' ? 'rgba(34,40,54,0.86)' : 'rgba(255,255,255,0.86)';
  const outFill = mode === 'dark' ? scene.outBubbleDark : scene.outBubbleLight;
  const schedFill = mode === 'dark' ? 'rgba(42,35,58,0.86)' : 'rgba(227,230,245,0.88)';
  const fill = incoming ? inFill : tone === 'scheduled' ? schedFill : outFill;
  const redact = useContext(Redact);
  const webCtx = web && onLongPress ? {
    onContextMenu: (e) => {
      e.preventDefault();
      measureAndOpen(ref, onLongPress);
    },
  } : undefined;
  return (
    <Pressable
      ref={ref}
      {...useNativeHold(ref, onLongPress)}
      testID={incoming ? 'bubble-in' : 'bubble-out'}
      onLayout={({ nativeEvent: { layout } }) => setSize((prev) => (prev && prev.w === layout.width && prev.h === layout.height ? prev : { w: layout.width, h: layout.height }))}
      delayLongPress={320}
      onLongPress={onLongPress ? () => measureAndOpen(ref, onLongPress) : undefined}
      style={({ pressed }) => [
        styles.bubble,
        { backgroundColor: fill },
        incoming && styles.bubbleIn,
        open && styles.bubbleOpen,
        pressed && onLongPress && { opacity: 0.92, transform: [{ scale: 0.985 }] },
      ]}
      {...webCtx}
    >
      <View pointerEvents="none" testID={incoming ? 'tail-in' : 'tail-own'} style={[styles.tail, incoming ? styles.tailIn : styles.tailOut]}>
        <View style={[styles.tailFill, { borderBottomColor: fill }]} />
        <View style={[styles.tailJoin, { backgroundColor: fill }]} />
      </View>
      <BubbleOutline size={size} incoming={incoming} stroke={mode === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.75)'} />
      {redact ? <Text testID="masked-text" style={[styles.bubbleText, styles.masked]}>{maskText(message.body)}</Text> : <>{web ? <Text style={styles.bubbleText}>{linkParts(message.body).map((p, i) => p.url ? <Text key={i} href={p.url} hrefAttrs={{ target: '_blank', rel: 'noopener noreferrer' }} style={styles.link}>{p.text}</Text> : p.text)}</Text> : <TextInput key={message.body} editable={false} multiline scrollEnabled={false} showSoftInputOnFocus={false} dataDetectorTypes="link" value={message.body} style={styles.bubbleText} />}</>}
    </Pressable>
  );
}

function MediaBubble({ kind, uri: stored, incoming, onOpenPhoto, onLongPress, pass }) {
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
      {...useNativeHold(ref, onLongPress)}
      testID={incoming ? `${kind}-in` : `${kind}-out`}
      accessibilityRole="button"
      accessibilityLabel={sticker ? 'View drawing' : 'View photo'}
      delayLongPress={320}
      onPress={pass ? undefined : () => { if (uri) onOpenPhoto?.(uri); }}
      onLongPress={onLongPress ? () => measureAndOpen(ref, onLongPress) : undefined}
      style={tap(styles.mediaBubble, sticker && styles.stickerBubble, !incoming && styles.mediaBubbleOut)}
      {...webCtx}
    >
      {redact ? null : uri ? <Image testID={sticker ? 'bubble-sticker' : 'bubble-photo'} source={{ uri }} resizeMode={sticker ? 'contain' : 'cover'} style={styles.mediaImage} /> : <ActivityIndicator testID="media-loading" style={styles.mediaImage} color={faint} />}
    </Pressable>
  );
}

/**
 * iOS fallback: the read-only TextInput used for native link detection can take the touch and keep the Pressable's own
 * onLongPress from firing. Touch events still bubble from it to the bubble, so time the hold here too (native only;
 * measureAndOpen ignores the duplicate if both fire).
 */
function useNativeHold(ref, onLongPress) {
  const timer = useRef(null), from = useRef(null);
  const clear = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => clear, []);
  if (web || !onLongPress) return null;
  return {
    onTouchStart: (e) => {
      const t = e.nativeEvent;
      from.current = { x: t.pageX, y: t.pageY };
      clear();
      timer.current = setTimeout(() => { timer.current = null; measureAndOpen(ref, onLongPress); }, 320);
    },
    onTouchMove: (e) => {
      const t = e.nativeEvent;
      if (from.current && Math.hypot(t.pageX - from.current.x, t.pageY - from.current.y) > 10) clear();
    },
    onTouchEnd: clear,
    onTouchCancel: clear,
  };
}

/** One hairline outline around the bubble AND its pointed tail, so the tail reads as part of the bubble instead of a piece pasted on.
 * Tail geometry mirrors the CSS tail: incoming tip 12pt above the top, 20pt from the left, vertical left edge; outgoing is the 180° rotation at the bottom-right. */
const TAIL_RISE = 12, TAIL_X = 20, TAIL_MEET = TAIL_X + 16 * (TAIL_RISE / 13), OUTLINE_PAD = 16;
export function bubbleOutlinePath(w, h, incoming) {
  const r = Math.min(18, w / 2, h / 2), f = (n) => +n.toFixed(2);
  const corners = [`A ${r} ${r} 0 0 1 ${f(w)} ${r}`, `L ${f(w)} ${f(h - r)}`, `A ${r} ${r} 0 0 1 ${f(w - r)} ${f(h)}`];
  if (incoming) return [`M ${r} 0`, `L ${TAIL_X} 0`, `L ${TAIL_X} ${-TAIL_RISE}`, `L ${f(TAIL_MEET)} 0`, `L ${f(w - r)} 0`, ...corners, `L ${r} ${f(h)}`, `A ${r} ${r} 0 0 1 0 ${f(h - r)}`, `L 0 ${r}`, `A ${r} ${r} 0 0 1 ${r} 0`, 'Z'].join(' ');
  return [`M ${r} 0`, `L ${f(w - r)} 0`, ...corners.slice(0, 2), `A ${r} ${r} 0 0 1 ${f(w - r)} ${f(h)}`, `L ${f(w - TAIL_X)} ${f(h)}`, `L ${f(w - TAIL_X)} ${f(h + TAIL_RISE)}`, `L ${f(w - TAIL_MEET)} ${f(h)}`, `L ${r} ${f(h)}`, `A ${r} ${r} 0 0 1 0 ${f(h - r)}`, `L 0 ${r}`, `A ${r} ${r} 0 0 1 ${r} 0`, 'Z'].join(' ');
}
function BubbleOutline({ size, incoming, stroke }) {
  if (!size) return null;
  const { w, h } = size;
  return (
    <Svg pointerEvents="none" width={w + 2} height={h + OUTLINE_PAD * 2} style={{ position: 'absolute', left: -1, top: -OUTLINE_PAD, overflow: 'visible' }}>
      <G transform={`translate(1, ${OUTLINE_PAD})`}>
        <Path d={bubbleOutlinePath(w, h, incoming)} fill="none" stroke={stroke} strokeWidth={1} strokeLinejoin="round" />
      </G>
    </Svg>
  );
}

/** Bubbles may grow to the full row width, edge to edge with the screen (0pt side gap, like YouTube feed cards); short messages stay compact. */
export const BUBBLE_EDGE_INSET = 0;

const makeStyles = ({ ink, quiet, bubble, link, mode }) => StyleSheet.create({
  messageStack: { gap: 6, alignSelf: 'stretch', paddingHorizontal: BUBBLE_EDGE_INSET },
  stackFlat: { marginTop: 0, gap: 4, paddingHorizontal: 0 }, open: { zIndex: 2, gap: 0 }, bubbleOpen: { marginBottom: 0 }, dim: { opacity: 0.35 },
  messageStackIn: { marginTop: 6 },
  dividerPill: { alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14, borderCurve: 'continuous', marginVertical: 6, backgroundColor: mode === 'dark' ? 'rgba(26,31,43,0.68)' : 'rgba(255,255,255,0.64)', boxShadow: mode === 'dark' ? '0 0 0 0.5px rgba(255,255,255,0.12)' : '0 0 0 0.5px rgba(255,255,255,0.72), 0 1px 4px rgba(0,0,0,0.04)', ...(web && { backdropFilter: 'blur(12px)' }) },
  dividerText: { color: mode === 'dark' ? '#C9D0DC' : '#4A4A4F', fontSize: 11, lineHeight: 15, fontVariant: ['tabular-nums'] },
  dividerDay: { color: mode === 'dark' ? '#F2F4F8' : '#2C2C2E', fontWeight: '600' },
  menuTextQuiet: { color: quiet, fontSize: 13, lineHeight: 17, paddingHorizontal: 16 },
  mediaBubble: { width: photoMaxWidth, maxWidth: '100%', aspectRatio: 4 / 3, borderRadius: 16, overflow: 'hidden', backgroundColor: bubble },
  stickerBubble: { width: 148, height: 148, aspectRatio: 1, backgroundColor: '#fff' },
  mediaBubbleOut: { alignSelf: 'flex-end' },
  mediaImage: { width: '100%', height: '100%' },
  bubble: { alignSelf: 'flex-end', maxWidth: '100%', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 10, marginBottom: 4, boxShadow: mode === 'dark' ? '0 2px 10px rgba(0,0,0,0.28)' : '0 2px 10px rgba(0,0,0,0.06)', ...(web && { backdropFilter: 'blur(14px)' }) },
  bubbleIn: { alignSelf: 'flex-start', marginTop: 10, marginBottom: 0 },
  tail: { position: 'absolute', width: 24, height: 20 },
  tailIn: { left: 20, top: -12 },
  tailOut: { right: 20, bottom: -12, transform: [{ rotate: '180deg' }] },
  tailFill: { position: 'absolute', left: 0, top: 0, width: 0, height: 0, borderRightWidth: 16, borderBottomWidth: 13, borderRightColor: 'transparent' },
  tailJoin: { position: 'absolute', left: 0, top: 11, width: 16, height: 8 },
  bubbleText: { color: ink, fontSize: 16, lineHeight: 21, padding: 0, wordBreak: 'break-word' },
  /** Bug-report mask: password-style dots in the quiet colour (sized so a masked line wraps like the real text). */
  link: { color: link },
  masked: { color: quiet, fontSize: 12, letterSpacing: 0.5 },
});
