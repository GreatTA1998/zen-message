import { ATTACH_VIDEO_FILE_ENABLED } from './attachments';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassPill } from './GlassPill';
import { OutlineIcon } from './OutlineIcons';
import { ToggleMenuRow } from './Toggle';
import { MenuMoreRow } from './MenuMoreRow';
import { ReactionStrip } from './ReactionBar';
import { useTheme, tap } from './chatTheme';
import { popoverFrame } from './replies';

const MENU_WIDTH = 196;
const HOLD_MENU_WIDTH = 228; // wide enough for 'Today 11:17 AM' + the mode badge on one line at 1.25x text
const REACTION_MENU_WIDTH = 332;
/** The one popover menu: optional timestamp header + rows [{ id, label, icon, onPress, alert, toggle }] in a frosted glass pill. */
export const ATTACH_MENU_WIDTH = ATTACH_VIDEO_FILE_ENABLED ? 196 : 148;
/** placement 'above' keeps the menu over its anchor's top edge (the attach menu sits above its composer); align 'start' lines its left edge up with the anchor's. */
export function ActionMenu({ testID, anchor, origin, header, detail, rows, placement = 'auto', align = 'center', width = MENU_WIDTH, minTop = 0 }) {
  const screen = useWindowDimensions(), insets = useSafeAreaInsets(), [height, setHeight] = useState(0), [more, setMore] = useState(null), { ink, alert: alertColor, styles } = useTheme(makeStyles);
  const f = popoverFrame({ anchor, width, height, screen, top: Math.max(insets.top, minTop), bottom: insets.bottom, placement, align });
  return (
    <View testID={testID} onLayout={(e) => setHeight(Math.ceil(e.nativeEvent.layout.height))} style={{ position: 'absolute', width, left: f.left - origin.x, top: f.top - origin.y, opacity: height ? 1 : 0 }}>
      <GlassPill style={styles.menu}>
        {header || detail ? (
          <>
            <View style={styles.header}>
              {header ? <Text testID={testID + '-time'} numberOfLines={1} style={styles.headerText}>{header}</Text> : null}
              {detail ? <Text testID={testID + '-type'} numberOfLines={1} style={styles.headerText}>{detail}</Text> : null}
            </View>
            <View style={styles.divider} />
          </>
        ) : null}
        {rows.map(({ id, label, icon, onPress, alert, toggle, more: moreRows }) => {
          if (toggle) {
            return <ToggleMenuRow key={id} testID={id} label={label} value={toggle.value} kind={toggle.kind} onPress={onPress} style={styles.row} textStyle={styles.text} />;
          }
          const main = (
            <Pressable key={id} testID={id} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={moreRows ? tap(styles.row, styles.moreMain) : tap(styles.row)}>
              {icon ? <OutlineIcon name={icon} size={17} color={alert ? alertColor : ink} /> : null}
              <Text style={[styles.text, alert && styles.alert]}>{label}</Text>
            </Pressable>
          );
          if (!moreRows) return main;
          const expanded = more === id;
          return (
            <View key={id}>
              <MenuMoreRow moreID={id + '-more'} expanded={expanded} onToggle={() => setMore((current) => current === id ? null : id)}>{main}</MenuMoreRow>
              {expanded ? (
                <View testID={id + '-submenu'} style={styles.submenu}>
                  {moreRows.map((sub) => (
                    <Pressable key={sub.id} testID={sub.id} accessibilityRole="button" accessibilityLabel={sub.label} onPress={sub.onPress} style={tap(styles.row)}>
                      {sub.icon ? <OutlineIcon name={sub.icon} size={17} color={sub.alert ? alertColor : ink} /> : null}
                      <Text style={[styles.text, sub.alert && styles.alert]}>{sub.label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
      </GlassPill>
    </View>
  );
}

/** Messenger-style long-press hold menu: floating emoji/sticker reaction bar above the Reply / Copy / Save sticker / Edit / Delete card. */
export function MessageMenu({
  anchor,
  origin,
  incoming = false,
  timestamp,
  messageType,
  myReaction = null,
  quickStickers = [],
  onReact,
  onMoreStickers,
  onReply,
  onCopy,
  onSaveMedia,
  saveMediaLabel = 'Save…',
  stickerSaved = false,
  onSaveSticker,
  onRemoveSticker,
  canEdit,
  onEdit,
  canDelete,
  onDelete,
  minTop = 0,
}) {
  const screen = useWindowDimensions(), insets = useSafeAreaInsets(), [height, setHeight] = useState(0);
  const { ink, alert: alertColor, styles } = useTheme(makeStyles);
  const maxWidth = Math.min(REACTION_MENU_WIDTH, Math.max(MENU_WIDTH, screen.width - 24));
  const showReactions = Boolean(onReact);
  const width = showReactions ? maxWidth : MENU_WIDTH;
  const f = popoverFrame({ anchor, width, height, screen, top: Math.max(insets.top, minTop), bottom: insets.bottom, placement: 'auto', align: 'center' });

  const rows = [
    ...(onReply ? [{ id: 'message-reply', label: 'Reply', icon: 'corner-up-left', onPress: onReply }] : []),
    ...(onCopy ? [{ id: 'message-copy', label: 'Copy', icon: 'copy', onPress: onCopy }] : []),
    ...(onSaveMedia ? [{ id: 'message-save-media', label: saveMediaLabel, icon: 'download', onPress: onSaveMedia }] : []),
    ...(onSaveSticker && !stickerSaved ? [{ id: 'message-save-sticker', label: 'Save sticker', icon: 'bookmark', onPress: onSaveSticker }] : []),
    ...(onRemoveSticker && stickerSaved ? [{ id: 'message-remove-sticker', label: 'Remove sticker', icon: 'bookmark', onPress: onRemoveSticker }] : []),
    ...(canEdit ? [{ id: 'message-edit', label: 'Edit', icon: 'edit-2', onPress: onEdit }] : []),
    ...(canDelete ? [{ id: 'message-delete', label: 'Delete', icon: 'trash-2', onPress: onDelete, alert: true }] : []),
  ];

  return (
    <View
      testID="message-menu"
      pointerEvents="box-none"
      onLayout={(e) => setHeight(Math.ceil(e.nativeEvent.layout.height))}
      style={[
        styles.holdWrap,
        { width, left: f.left - origin.x, top: f.top - origin.y, opacity: height ? 1 : 0 },
        incoming ? styles.holdAlignStart : styles.holdAlignEnd,
      ]}
    >
      {showReactions ? (
        <GlassPill testID="message-reaction-bar" style={styles.reactionPill}>
          <ReactionStrip
            myReaction={myReaction}
            stickers={quickStickers}
            onReact={onReact}
            onMoreStickers={onMoreStickers}
          />
        </GlassPill>
      ) : null}
      <GlassPill style={[styles.menu, styles.holdCard, { width: Math.min(HOLD_MENU_WIDTH, maxWidth) }]}>
        {timestamp || messageType ? (
          <>
            <View style={[styles.header, styles.headerRow]}>
              {timestamp ? <Text testID="message-menu-time" numberOfLines={1} style={[styles.headerText, styles.headerTime]}>{timestamp}</Text> : null}
              {messageType ? <View testID="message-menu-type-badge" style={styles.typeBadge}><Text testID="message-menu-type" numberOfLines={1} style={[styles.headerText, styles.typeBadgeText, messageType === 'live' ? styles.typeBadgeLive : messageType === 'defer' ? styles.typeBadgeDefer : styles.typeBadgeZen]}>{messageType}</Text></View> : null}
            </View>
            <View style={styles.divider} />
          </>
        ) : null}
        {rows.map(({ id, label, icon, onPress, alert }) => (
          <Pressable key={id} testID={id} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={tap(styles.row)}>
            {icon ? <OutlineIcon name={icon} size={17} color={alert ? alertColor : ink} /> : null}
            <Text style={[styles.text, alert && styles.alert]}>{label}</Text>
          </Pressable>
        ))}
      </GlassPill>
    </View>
  );
}

/** Report a person or group: an optional note, then Report, or Report and block (people only). Mounted per use, so the note starts empty. */
export function ReportSheet({ name, canBlock, onCancel, onSend }) {
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false), { styles, placeholder, mode: scheme } = useTheme(makeStyles);
  const send = async (block) => { setBusy(true); try { await onSend(note.trim(), block); } finally { setBusy(false); } };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable testID="report-sheet-backdrop" accessibilityLabel="Cancel" onPress={onCancel} style={styles.scrim} />
      <View testID="report-sheet" style={styles.card}>
        <Text style={styles.title}>Report {name}</Text>
        <Text style={styles.body}>This sends the developer their ID and the last few messages of this chat.</Text>
        <TextInput testID="report-note" value={note} onChangeText={setNote} multiline placeholder="Add a note (optional)" keyboardAppearance={scheme} placeholderTextColor={placeholder} style={styles.input} />
        <View style={styles.actions}>
          <Pressable testID="report-cancel" accessibilityRole="button" onPress={onCancel} style={tap(styles.btn)}><Text style={styles.text}>Cancel</Text></Pressable>
          <Pressable testID="report-send" accessibilityRole="button" accessibilityLabel="Send report" disabled={busy} onPress={() => send(false)} style={tap(styles.btn, styles.btnOn)}><Text style={[styles.text, styles.onText]}>Report</Text></Pressable>
        </View>
        {canBlock ? <Pressable testID="report-and-block" accessibilityRole="button" accessibilityLabel="Report and block" disabled={busy} onPress={() => send(true)} style={tap(styles.btn, styles.btnAlert)}><Text style={[styles.text, styles.onText]}>Report and block</Text></Pressable> : null}
      </View>
    </Modal>
  );
}

/** Edit (prefilled text) or the simple delete confirm. Mounted per use (keyed), so its draft starts from the message. */
export function MessageSheet({ mode, message, onCancel, onConfirm }) {
  const [text, setText] = useState(message.body || ''), { styles, faint, placeholder, mode: scheme } = useTheme(makeStyles), del = mode === 'delete';
  const ok = del || (text.trim().length > 0 && text.trim() !== message.body);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable testID="message-sheet-backdrop" accessibilityLabel="Cancel" onPress={onCancel} style={styles.scrim} />
      <View testID={del ? 'message-delete-confirm' : 'message-edit-sheet'} style={styles.card}>
        <Text style={styles.title}>{del ? 'Delete message?' : 'Edit message'}</Text>
        {del ? <Text style={styles.body}>It is removed for both of you. This cannot be undone.</Text> : <TextInput testID="message-edit-input" value={text} onChangeText={setText} multiline autoFocus keyboardAppearance={scheme} placeholderTextColor={placeholder} style={styles.input} />}
        <View style={styles.actions}>
          <Pressable testID="message-sheet-cancel" accessibilityRole="button" onPress={onCancel} style={tap(styles.btn)}><Text style={styles.text}>Cancel</Text></Pressable>
          <Pressable testID="message-sheet-confirm" accessibilityRole="button" accessibilityLabel={del ? 'Delete message permanently' : 'Save'} accessibilityState={{ disabled: !ok }} disabled={!ok} onPress={() => onConfirm(text)} style={tap(styles.btn, ok && (del ? styles.btnAlert : styles.btnOn))}><Text style={[styles.text, ok ? styles.onText : { color: faint }]}>{del ? 'Delete' : 'Save'}</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ ink, paper, well, alert, meta, mode, tokens: tk }) => StyleSheet.create({
  holdWrap: { position: 'absolute', gap: 8 },
  holdAlignStart: { alignItems: 'flex-start' },
  holdAlignEnd: { alignItems: 'flex-end' },
  // Same near-opaque backing as the hold card so message text behind the reaction bar does not bleed through.
  reactionPill: { flexGrow: 0, flexShrink: 0, width: '100%', maxWidth: '100%', borderRadius: 25, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: tk.menu.bg, boxShadow: mode === 'dark' ? '0 6px 20px rgba(0,0,0,0.45)' : '0 6px 20px rgba(0,0,0,0.14)' },
  // Near-opaque surface so the header stays crisp when the card floats over a dark navy bubble (Liquid Glass / frosted glass let it bleed through).
  holdCard: { backgroundColor: tk.menu.bg },
  menu: { borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden', paddingVertical: 4, boxShadow: mode === 'dark' ? '0 6px 20px rgba(0,0,0,0.45)' : '0 6px 20px rgba(0,0,0,0.14)' },
  header: { paddingVertical: 8, paddingHorizontal: 16 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  headerTime: { flexShrink: 1, color: ink },
  typeBadge: { flexShrink: 0, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: tk.intentThumb },
  typeBadgeText: { fontSize: 11, lineHeight: 14, fontWeight: '600' },
  typeBadgeZen: { color: tk.intentZenActive },
  typeBadgeDefer: { color: tk.intentDeferActive },
  typeBadgeLive: { color: tk.intentLiveActive },
  headerText: { color: meta, fontSize: 12, lineHeight: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(60,60,67,0.12)', marginHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 16 },
  moreMain: { flex: 1, minWidth: 0, minHeight: 44 },
  submenu: { marginHorizontal: 8, marginBottom: 4, borderRadius: 12, borderCurve: 'continuous', backgroundColor: well, overflow: 'hidden' },
  text: { color: ink, fontSize: 15, lineHeight: 20, fontWeight: '500' }, alert: { color: alert }, onText: { color: paper },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.35)' },
  card: { position: 'absolute', top: 110, left: 24, right: 24, padding: 20, gap: 12, borderRadius: 24, borderCurve: 'continuous', backgroundColor: paper },
  title: { color: ink, fontSize: 18, fontWeight: '700' }, body: { color: ink, fontSize: 14, lineHeight: 19 },
  input: { minHeight: 46, maxHeight: 180, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderCurve: 'continuous', backgroundColor: well, color: ink, fontSize: 16 },
  actions: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, height: 46, borderRadius: 12, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: well },
  btnOn: { backgroundColor: ink }, btnAlert: { backgroundColor: alert },
});
