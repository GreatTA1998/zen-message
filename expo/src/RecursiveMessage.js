import { useCallback, useContext, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PersonAvatar } from './contacts';
import { Redact, useTheme, tap, web } from './chatTheme';
import { replyLabel } from './replies';

/** Tracks collapsed reply branches by parent message id. All replies are open by default. */
export function useCollapsedThreads() {
  const [collapsed, setCollapsed] = useState(() => new Set());
  const isCollapsed = useCallback((id) => collapsed.has(id), [collapsed]);
  const toggle = useCallback((id) => setCollapsed((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }), []);
  const expand = useCallback((id) => setCollapsed((cur) => {
    if (!cur.has(id)) return cur;
    const next = new Set(cur);
    next.delete(id);
    return next;
  }), []);
  const reset = useCallback(() => setCollapsed((cur) => (cur.size ? new Set() : cur)), []);
  return { isCollapsed, toggle, expand, reset };
}

/** Quiet minimal pill shown ONLY when a message's replies are collapsed (or a group speaker label). */
export function ReplyTrigger({ messageId, replyCount = 0, speaker, onOpen, style }) {
  const { styles } = useTheme(makeStyles), redact = useContext(Redact);
  if (!replyCount && !speaker) return null;
  return (
    <View style={[styles.meta, style]}>
      {speaker ? (
        <View pointerEvents="none" testID={'speaker-' + messageId} style={styles.speaker}>
          <PersonAvatar id={speaker.id} name={speaker.name} uri={speaker.uri} size={18} />
          <Text pointerEvents="none" numberOfLines={1} style={[styles.label, styles.labelOn]}>{redact ? '••' : speaker.name || speaker.id}</Text>
        </View>
      ) : null}
      {replyCount > 0 ? (
        <Pressable testID={'reply-' + messageId} accessibilityRole="button" accessibilityLabel={replyLabel(replyCount)} hitSlop={8} onPress={onOpen} style={tap(styles.trigger, styles.triggerOn)}>
          <Text style={[styles.label, styles.labelOn]}>{replyLabel(replyCount)}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** One indented level of inline replies under its parent message, joined by a thin quiet vertical guide line. */
export function InlineReplies({ depth, replies, renderMessage }) {
  const { styles } = useTheme(makeStyles);
  if (!replies?.length) return null;
  return (
    <View testID={'inline-replies-' + depth} style={[styles.thread, depth > 0 && styles.threadNested]}>
      <View pointerEvents="none" style={styles.line} />
      <View style={styles.list}>{replies.map(renderMessage)}</View>
    </View>
  );
}

const makeStyles = ({ quiet, ink, mode }) => StyleSheet.create({
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10 },
  speaker: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: 160, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, backgroundColor: mode === 'dark' ? 'rgba(26,31,43,0.72)' : 'rgba(255,255,255,0.76)' },
  trigger: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11, paddingVertical: 4, borderRadius: 14, borderCurve: 'continuous' },
  triggerOn: { backgroundColor: mode === 'dark' ? 'rgba(34,40,54,0.84)' : 'rgba(255,255,255,0.88)', shadowColor: '#000', shadowOpacity: mode === 'dark' ? 0.28 : 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, ...(web && { backdropFilter: 'blur(12px)' }) },
  label: { color: quiet, fontSize: 12, lineHeight: 16 },
  labelOn: { color: ink, fontWeight: '500' },
  thread: { marginLeft: 16, paddingLeft: 14, paddingTop: 8, paddingBottom: 2 },
  threadNested: { marginLeft: 10, paddingLeft: 12, paddingTop: 8 },
  line: { position: 'absolute', left: 0, top: 6, bottom: 4, width: 1.5, borderRadius: 1, backgroundColor: mode === 'dark' ? 'rgba(226,232,240,0.18)' : 'rgba(30,41,59,0.16)' },
  list: { gap: 8 },
});
