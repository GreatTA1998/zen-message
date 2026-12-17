import { cloneElement, useContext, useRef } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { PersonAvatar } from './contacts';
import { Redact, useTheme, tap, web } from './chatTheme';
import { messageTime, replyFrame, replyLabel } from './replies';

/** Inline trigger under every message: "↩ reply", or the repliers' faces + "N replies", plus "⋯" on your own. Each opens its popover anchored to its message. In a group, someone else's message leads with its speaker. */
export function ReplyTrigger({ messageId, at, replies = [], who, speaker, onOpen, onMore, style }) {
  const ref = useRef(null), moreRef = useRef(null), { quiet, styles } = useTheme(makeStyles), n = replies.length, redact = useContext(Redact);
  const faces = [...new Map(replies.map((r) => [who?.(r)?.id ?? r.direction, who?.(r)])).values()].filter(Boolean).slice(-3);
  const measure = () => ref.current?.measureInWindow((x, y, width, height) => onOpen({ x, y, width, height }));
  const openMore = () => moreRef.current?.measureInWindow((x, y, width, height) => onMore({ x, y, width, height }));
  const open = () => { if (!Keyboard.isVisible()) return measure(); const sub = Keyboard.addListener('keyboardDidHide', go), t = setTimeout(go, 600); function go() { sub.remove(); clearTimeout(t); requestAnimationFrame(measure); } Keyboard.dismiss(); };
  return (
    <View style={[styles.meta, style]}>
      {speaker ? <View testID={'speaker-' + messageId} style={styles.speaker}><PersonAvatar id={speaker.id} name={redact ? '•' : speaker.name} uri={redact ? null : speaker.uri} size={18} /><Text numberOfLines={1} style={[styles.label, styles.labelOn]}>{redact ? '••' : speaker.name || speaker.id}</Text></View> : null}
      <Text testID={'time-' + messageId} style={styles.label}>{messageTime(at)}</Text>
      <Pressable ref={ref} testID={'reply-' + messageId} accessibilityRole="button" accessibilityLabel={n ? replyLabel(n) : 'Reply'} hitSlop={10} onPress={open} style={tap(styles.trigger, n && styles.triggerOn)}>
        {n ? faces.map((p, i) => <PersonAvatar key={p.id} id={p.id} name={p.name} uri={p.uri} size={18} style={i ? styles.overlap : null} />) : <MaterialIcons name="reply" size={16} color={quiet} />}
        <Text style={[styles.label, n && styles.labelOn]}>{replyLabel(n)}</Text>
      </Pressable>
      {onMore ? <Pressable ref={moreRef} testID={'more-' + messageId} accessibilityRole="button" accessibilityLabel="More" hitSlop={10} onPress={openMore} style={tap(styles.trigger)}><MaterialIcons name="more-horiz" size={16} color={quiet} /></Pressable> : null}
    </View>
  );
}

/** One depth of the fractal thread: an elevated card strictly below its source message holding the replies and, at the deepest open level only, the shared composer. It renders hidden once to measure its natural height, then the thread lifts to make room. */
export function ReplyPopover({ depth, anchor, origin, incoming, width, limitY, ready, onMeasured, onScroll, replies, renderMessage, composer }) {
  const { width: screenWidth } = useWindowDimensions(), { styles } = useTheme(makeStyles), f = replyFrame({ anchor, width, incoming, screenWidth, limitY });
  return (
    <View testID={'reply-popover-' + depth} onLayout={(e) => { if (!ready) onMeasured(Math.ceil(e.nativeEvent.layout.height)); }} style={[styles.popover, { width, left: f.left - origin.x, top: f.top - origin.y }, ready ? { maxHeight: f.maxHeight } : { opacity: 0 }]}>
      {replies.length ? <ScrollView style={styles.list} contentContainerStyle={styles.listIn} keyboardShouldPersistTaps="handled" scrollEventThrottle={16} onScroll={onScroll}>{replies.map(renderMessage)}</ScrollView> : null}
      {composer ? cloneElement(composer, { room: f.maxHeight - 16 - (replies.length ? 36 : 0) }) : null}
    </View>
  );
}

/** Dims (and on web blurs) the chat under an open level and lifts a copy of its source message above it, at the source's live window rect, clipped under the header (clip). Tapping outside closes that level. */
export function ReplyScrim({ depth, cut, origin, clip, onClose, children }) {
  const { styles } = useTheme(makeStyles);
  return [
    <Pressable key="scrim" testID={'reply-backdrop-' + depth} accessibilityLabel="Close replies" onPress={onClose} style={[StyleSheet.absoluteFill, styles.scrim]} />,
    <View key="source" pointerEvents="box-none" style={[StyleSheet.absoluteFill, { top: clip, overflow: 'hidden' }]}><View testID={'reply-source-' + depth} style={{ position: 'absolute', left: cut.x - origin.x, top: cut.y - origin.y - clip, width: cut.width }}>{children}</View></View>,
  ];
}

const makeStyles = ({ quiet, ink, well, lift, edge, veil, mode }) => StyleSheet.create({
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8 }, speaker: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: 160 },
  trigger: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10 },
  triggerOn: { backgroundColor: well }, overlap: { marginLeft: -9 },
  label: { color: quiet, fontSize: 13, lineHeight: 17 }, labelOn: { color: ink, fontWeight: '600' },
  popover: { position: 'absolute', padding: 8, gap: 8, borderRadius: 24, borderCurve: 'continuous', backgroundColor: lift, boxShadow: `0 0 0 1px ${edge}, 0 12px 36px rgba(0,0,0,${mode === 'dark' ? 0.55 : 0.25})` },
  scrim: { backgroundColor: veil, ...(web && { backdropFilter: 'blur(6px)' }) },
  list: { flexGrow: 0, flexShrink: 1 }, listIn: { gap: 12 },
});
