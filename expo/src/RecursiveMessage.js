import { cloneElement, createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { PersonAvatar } from './contacts';
import { Redact, useTheme, tap, web } from './chatTheme';
import { useCellLayout, useThreadHoldStyle, useThreadInnerRef, useThreadShiftStyle, useCellTop } from './useThreadAnchor';
import { replyLabel } from './replies';

/** Clean frosted chip shown ONLY under messages that have existing replies (or a group speaker label). Per-message timestamp, Reply, Edit, and Delete live in the long-press menu. */
export function ReplyTrigger({ messageId, replies = [], who, speaker, onOpen, style }) {
  const { styles } = useTheme(makeStyles), n = replies.length, redact = useContext(Redact);
  if (!n && !speaker) return null;
  const faces = [...new Map(replies.map((r) => [who?.(r)?.id ?? r.direction, who?.(r)])).values()].filter(Boolean).slice(-3);
  return (
    <View pointerEvents="box-none" style={[styles.meta, style]}>
      {speaker ? (
        <View pointerEvents="none" testID={'speaker-' + messageId} style={styles.speaker}>
          <PersonAvatar id={speaker.id} name={speaker.name} uri={speaker.uri} size={18} />
          <Text pointerEvents="none" numberOfLines={1} style={[styles.label, styles.labelOn]}>{redact ? '••' : speaker.name || speaker.id}</Text>
        </View>
      ) : null}
      {n ? (
        <Pressable testID={'reply-' + messageId} accessibilityRole="button" accessibilityLabel={replyLabel(n)} hitSlop={8} onPress={onOpen} style={tap(styles.trigger, styles.triggerOn)}>
          {faces.map((p, i) => <PersonAvatar key={p.id} id={p.id} name={p.name} uri={p.uri} size={18} style={i ? styles.overlap : null} />)}
          <Text style={[styles.label, styles.labelOn]}>{replyLabel(n)}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** replyStack is the reply state: open(depth, id, { focus }) pushes that message's thread (or closes if already on top) and tracks whether the composer should auto-focus. */
export function useReplyThread() {
  const [state, setState] = useState({ stack: [], focusTarget: null });
  const open = (depth, id, opts = {}) => setState((cur) => {
    const focus = Boolean(opts?.focus);
    if (cur.stack[depth] === id) return focus ? { stack: cur.stack, focusTarget: id } : { stack: cur.stack.slice(0, depth), focusTarget: null };
    return { stack: [...cur.stack.slice(0, depth), id], focusTarget: focus ? id : null };
  });
  const close = (depth) => setState((cur) => ({ stack: cur.stack.slice(0, depth ?? cur.stack.length - 1), focusTarget: null }));
  return { stack: state.stack, focusTarget: state.focusTarget, open, close };
}

/** Id of the root message whose thread is open (null when none), read by the stable list cell wrapper. */
export const OpenRoot = createContext(null);
/** List cell wrapper. While a thread is open: the open root's cell sits above the backdrop and lets empty-space touches through; every other cell sits below the backdrop, which takes its touches. */
export function ReplyCell({ item, style, ...rest }) {
  const root = useContext(OpenRoot), cellLayout = useCellLayout(item.id), shift = useThreadShiftStyle(), innerRef = useThreadInnerRef(item.id), hold = useThreadHoldStyle();
  const layer = root == null ? null : root === item.id ? { zIndex: 2 } : { zIndex: 0 };
  const cellRef = useRef(null), cellTop = useCellTop(item.id);
  const reportHeight = (h) => cellLayout?.({ nativeEvent: { layout: { height: h } } });
  useLayoutEffect(() => {
    if (!web) return;
    const node = cellRef.current;
    if (!node) return;
    const measure = () => { const r = node.getBoundingClientRect?.(); if (r) reportHeight(r.height); };
    measure();
    if (typeof window === 'undefined' || !window.ResizeObserver) return;
    const ro = new window.ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, [item.id, cellLayout]);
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

const makeStyles = ({ quiet, ink, veil, rule, mode }) => StyleSheet.create({
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  speaker: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: 160, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, backgroundColor: mode === 'dark' ? 'rgba(26,31,43,0.72)' : 'rgba(255,255,255,0.76)' },
  trigger: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14, borderCurve: 'continuous' },
  triggerOn: { backgroundColor: mode === 'dark' ? 'rgba(34,40,54,0.84)' : 'rgba(255,255,255,0.84)', shadowColor: '#000', shadowOpacity: mode === 'dark' ? 0.28 : 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, ...(web && { backdropFilter: 'blur(12px)' }) },
  overlap: { marginLeft: -9 },
  label: { color: quiet, fontSize: 12, lineHeight: 16 }, labelOn: { color: ink, fontWeight: '600' },
  popover: { marginLeft: 12, paddingLeft: 14, paddingTop: 14, paddingBottom: 4, gap: 12 },
  line: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, borderRadius: 1, backgroundColor: rule }, nested: { marginRight: 15 },
  backdrop: { zIndex: 5 },
  scrim: { backgroundColor: veil, ...(web && { backdropFilter: 'blur(6px)' }) },
  list: { flexGrow: 0, flexShrink: 1 }, listIn: { gap: 12 },
});
