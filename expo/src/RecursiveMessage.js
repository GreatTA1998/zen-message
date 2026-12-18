import { cloneElement, createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { OutlineIcon } from './OutlineIcons';
import { PersonAvatar } from './contacts';
import { Redact, useTheme, tap, web } from './chatTheme';
import { useCellLayout, useThreadHoldStyle, useThreadInnerRef, useThreadShiftStyle, useCellTop } from './useThreadAnchor';
import { messageTime, replyLabel } from './replies';

/** Inline trigger under every message: a reply icon, or the repliers' faces + "N replies", plus "⋯" on your own. Each opens its popover anchored to its message. In a group, someone else's message leads with its speaker. */
export function ReplyTrigger({ messageId, at, replies = [], who, speaker, onOpen, onMore, style }) {
  const moreRef = useRef(null), { quiet, meta, styles } = useTheme(makeStyles), n = replies.length, redact = useContext(Redact);
  const openMore = () => moreRef.current?.measureInWindow((x, y, width, height) => onMore({ x, y, width, height }));
  const faces = [...new Map(replies.map((r) => [who?.(r)?.id ?? r.direction, who?.(r)])).values()].filter(Boolean).slice(-3);
  return (
    <View pointerEvents="box-none" style={[styles.meta, style]}>
      {speaker ? <View pointerEvents="box-none" testID={'speaker-' + messageId} style={styles.speaker}><PersonAvatar id={speaker.id} name={speaker.name} uri={speaker.uri} size={18} /><Text pointerEvents="none" numberOfLines={1} style={[styles.label, styles.labelOn]}>{redact ? '••' : speaker.name || speaker.id}</Text></View> : null}
      <Text pointerEvents="none" testID={'time-' + messageId} style={[styles.label, { color: meta }]}>{messageTime(at)}</Text>
      <Pressable testID={'reply-' + messageId} accessibilityRole="button" accessibilityLabel={n ? replyLabel(n) : 'Reply'} hitSlop={10} onPress={onOpen} style={tap(styles.trigger, n && styles.triggerOn)}>
        {n ? <>{faces.map((p, i) => <PersonAvatar key={p.id} id={p.id} name={p.name} uri={p.uri} size={18} style={i ? styles.overlap : null} />)}<Text style={[styles.label, styles.labelOn]}>{replyLabel(n)}</Text></> : <OutlineIcon name="corner-up-left" size={20} color={meta} />}
      </Pressable>
      {onMore ? <Pressable ref={moreRef} testID={'more-' + messageId} accessibilityRole="button" accessibilityLabel="More" hitSlop={10} onPress={openMore} style={tap(styles.trigger)}><OutlineIcon name="more-vertical" size={20} color={meta} /></Pressable> : null}
    </View>
  );
}

/** replyStack is the only reply state: open(depth, id) pushes that message's thread (or closes it if already on top); close() pops one level. Everything else is derived from stack while rendering. */
export function useReplyThread() {
  const [stack, setStack] = useState([]);
  const open = (depth, id) => setStack((s) => (s[depth] === id ? s.slice(0, depth) : [...s.slice(0, depth), id]));
  const close = (depth) => setStack((s) => s.slice(0, depth ?? s.length - 1));
  return { stack, open, close };
}

/** Id of the root message whose thread is open (null when none), read by the stable list cell wrapper. */
export const OpenRoot = createContext(null);
/** List cell wrapper. While a thread is open: the open root's cell sits above the backdrop and lets empty-space touches through; every other cell sits below the backdrop, which takes its touches. */
export function ReplyCell({ item, style, ...rest }) {
  const root = useContext(OpenRoot), cellLayout = useCellLayout(item.id), shift = useThreadShiftStyle(), innerRef = useThreadInnerRef(item.id), hold = useThreadHoldStyle();
  const layer = root == null ? null : root === item.id ? { zIndex: 2 } : { zIndex: 0 };
  const cellRef = useRef(null), cellTop = useCellTop(item.id);
  // Read the new height in the layout effect (after commit, before the mount reaches the screen) so the anchor's correction lands in the
  // same frame; onLayout is delivered to JS only after the new layout has been mounted, a frame later. onLayout stays as a native fallback.
  useLayoutEffect(() => { const node = cellRef.current; if (!node) return; const h = node.offsetHeight; if (typeof h === 'number' && h > 0) reportHeight(h); if (web) cellTop?.(node.offsetTop); });
  const reportHeight = (height) => cellLayout?.({ nativeEvent: { layout: { height } } });
  const onLayout = (e) => { rest.onLayout?.(e); if (!web) { reportHeight(e.nativeEvent.layout.height); cellTop?.(e.nativeEvent.layout.y); } };
  return <View {...rest} ref={(n) => { cellRef.current = n; if (typeof rest.ref === 'function') rest.ref(n); }} onLayout={onLayout} pointerEvents={root != null && root === item.id ? 'box-none' : undefined} style={[style, layer]}><Animated.View ref={innerRef} pointerEvents="box-none" style={[shift, hold]}>{rest.children}</Animated.View></View>;
}
/** Style for the list footer wrapper that holds the backdrop: fills the list content between the dimmed cells (zIndex 0) and the open root's cell (zIndex 2). */
export const backdropLayer = { ...StyleSheet.absoluteFill, zIndex: 1 };

/** Dims (and on web blurs) the whole chat behind the open thread; tapping it closes the thread. */
export function ReplyBackdrop({ onClose }) {
  const { styles } = useTheme(makeStyles);
  return <Pressable testID="reply-backdrop" accessibilityLabel="Close replies" onPress={onClose} style={[StyleSheet.absoluteFill, styles.scrim, styles.backdrop]} />;
}

/** Replies sit in a plain View, not a ScrollView: on iOS Fabric a ScrollView's hit test returns its inner UIScrollView, which is not the component view itself,
 * so pointerEvents="box-none" on it still claims every empty-space touch inside the thread. The chat's own list scrolls the thread instead. */
/** One depth of the fractal thread, indented under its source bubble and joined to it by a vertical thread line: the replies and, at the deepest open level only, the shared composer. */
export function ReplyPopover({ depth, replies, renderMessage, composer }) {
  const { styles } = useTheme(makeStyles);
  return (
    <View pointerEvents="box-none" testID={'reply-popover-' + depth} style={[styles.popover, depth > 0 && styles.nested]}>
      <View pointerEvents="none" style={styles.line} />
      {replies.length ? <View pointerEvents="box-none" style={[styles.list, styles.listIn]}>{replies.map(renderMessage)}</View> : null}
      {composer ? cloneElement(composer, { room: 360 }) : null}
    </View>
  );
}

const makeStyles = ({ quiet, ink, well, veil, rule }) => StyleSheet.create({
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 }, speaker: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: 160 },
  trigger: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10 },
  triggerOn: { backgroundColor: well }, overlap: { marginLeft: -9 },
  label: { color: quiet, fontSize: 13, lineHeight: 17 }, labelOn: { color: ink, fontWeight: '600' },
  popover: { marginLeft: 12, paddingLeft: 14, paddingTop: 14, paddingBottom: 4, gap: 12 },
  line: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, borderRadius: 1, backgroundColor: rule }, nested: { marginRight: 15 },
  backdrop: { zIndex: 5 },
  scrim: { backgroundColor: veil, ...(web && { backdropFilter: 'blur(6px)' }) },
  list: { flexGrow: 0, flexShrink: 1 }, listIn: { gap: 12 },
});
