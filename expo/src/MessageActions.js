import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassPill } from './GlassPill';
import { useTheme, tap } from './chatTheme';
import { popoverFrame } from './replies';

const MENU_WIDTH = 168;
/** "⋯" menu under your own message: Edit (text only) and Delete. Rendered inside the ChatScreen menu layer, anchored to the button. */
export function MessageMenu({ anchor, origin, canEdit, onEdit, onDelete }) {
  const screen = useWindowDimensions(), insets = useSafeAreaInsets(), [height, setHeight] = useState(0), { styles } = useTheme(makeStyles);
  const f = popoverFrame({ anchor, width: MENU_WIDTH, height, screen, top: insets.top, bottom: insets.bottom });
  const row = (id, label, onPress, alert) => <Pressable key={id} testID={id} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={tap(styles.row)}><Text style={[styles.text, alert && styles.alert]}>{label}</Text></Pressable>;
  return (
    <View testID="message-menu" onLayout={(e) => setHeight(Math.ceil(e.nativeEvent.layout.height))} style={{ position: 'absolute', width: MENU_WIDTH, left: f.left - origin.x, top: f.top - origin.y, opacity: height ? 1 : 0 }}>
      <GlassPill style={styles.menu}>{canEdit ? row('message-edit', 'Edit', onEdit) : null}{row('message-delete', 'Delete', onDelete, true)}</GlassPill>
    </View>
  );
}

/** Edit (prefilled text) or the simple delete confirm. Mounted per use (keyed), so its draft starts from the message. */
export function MessageSheet({ mode, message, onCancel, onConfirm }) {
  const [text, setText] = useState(message.body || ''), { styles, faint, mode: scheme } = useTheme(makeStyles), del = mode === 'delete';
  const ok = del || (text.trim().length > 0 && text.trim() !== message.body);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable testID="message-sheet-backdrop" accessibilityLabel="Cancel" onPress={onCancel} style={styles.scrim} />
      <View testID={del ? 'message-delete-confirm' : 'message-edit-sheet'} style={styles.card}>
        <Text style={styles.title}>{del ? 'Delete message?' : 'Edit message'}</Text>
        {del ? <Text style={styles.body}>It is removed for both of you. This cannot be undone.</Text> : <TextInput testID="message-edit-input" value={text} onChangeText={setText} multiline autoFocus keyboardAppearance={scheme} placeholderTextColor={faint} style={styles.input} />}
        <View style={styles.actions}>
          <Pressable testID="message-sheet-cancel" accessibilityRole="button" onPress={onCancel} style={tap(styles.btn)}><Text style={styles.text}>Cancel</Text></Pressable>
          <Pressable testID="message-sheet-confirm" accessibilityRole="button" accessibilityLabel={del ? 'Delete message permanently' : 'Save'} accessibilityState={{ disabled: !ok }} disabled={!ok} onPress={() => onConfirm(text)} style={tap(styles.btn, ok && (del ? styles.btnAlert : styles.btnOn))}><Text style={[styles.text, ok ? styles.onText : { color: faint }]}>{del ? 'Delete' : 'Save'}</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ ink, paper, well, alert }) => StyleSheet.create({
  menu: { borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden' },
  row: { paddingVertical: 13, paddingHorizontal: 18 }, text: { color: ink, fontSize: 16, lineHeight: 21 }, alert: { color: alert }, onText: { color: paper },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.35)' },
  card: { position: 'absolute', top: 110, left: 24, right: 24, padding: 20, gap: 12, borderRadius: 24, borderCurve: 'continuous', backgroundColor: paper },
  title: { color: ink, fontSize: 18, fontWeight: '700' }, body: { color: ink, fontSize: 14, lineHeight: 19 },
  input: { minHeight: 46, maxHeight: 180, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderCurve: 'continuous', backgroundColor: well, color: ink, fontSize: 16 },
  actions: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, height: 46, borderRadius: 12, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: well },
  btnOn: { backgroundColor: ink }, btnAlert: { backgroundColor: alert },
});
