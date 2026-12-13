import { useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme, tap } from './chatTheme';
import { DrawModal } from './DrawModal';
import { pickLibraryPhoto } from './pickPhoto';

/** Bug report page sheet: auto-captured screenshot (tap to draw over it), a note, and Send. */
export function BugReportSheet({ visible, shot, onShot, onClose, onSend }) {
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false), [drawing, setDrawing] = useState(false), { ink, paper, faint, mode, styles } = useTheme(makeStyles);
  const ready = !busy && Boolean(note.trim() || shot);
  const send = async () => { setBusy(true); try { await onSend({ note, shot }); setNote(''); } finally { setBusy(false); } };
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View testID="bug-report" style={styles.sheet}>
        <View style={styles.head}>
          <Pressable testID="bug-cancel" accessibilityRole="button" onPress={onClose} hitSlop={8} style={tap(styles.side)}><Text style={styles.action}>Cancel</Text></Pressable>
          <Text style={styles.title}>Report a bug</Text>
          <View style={styles.side} />
        </View>
        {shot ? (
          <Pressable testID="bug-shot" accessibilityRole="button" accessibilityLabel="Draw on screenshot" onPress={() => setDrawing(true)} style={tap(styles.card)}>
            <Image source={{ uri: shot }} resizeMode="contain" style={styles.shot} />
            <View style={styles.badge}><Feather name="edit-2" size={13} color="#fff" /><Text style={styles.badgeText}>Tap to draw</Text></View>
            <Pressable testID="bug-shot-clear" accessibilityRole="button" accessibilityLabel="Remove screenshot" onPress={() => onShot(null)} hitSlop={8} style={tap(styles.clear)}><Feather name="x" size={14} color="#fff" /></Pressable>
          </Pressable>
        ) : (
          <Pressable testID="bug-pick" accessibilityRole="button" onPress={async () => onShot(await pickLibraryPhoto().catch(() => null))} style={tap(styles.card, styles.pick)}>
            <Feather name="image" size={20} color={ink} /><Text style={styles.action}>Add a screenshot</Text>
          </Pressable>
        )}
        <TextInput testID="bug-note" value={note} onChangeText={setNote} placeholder="What felt broken or confusing?" placeholderTextColor={faint} keyboardAppearance={mode} multiline style={styles.note} />
        <Pressable testID="bug-send" accessibilityRole="button" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={send} style={tap(styles.send, ready && styles.sendReady)}>
          {busy ? <ActivityIndicator color={paper} /> : <Text style={[styles.sendText, ready && styles.sendTextReady]}>Send report</Text>}
        </Pressable>
      </View>
      <DrawModal visible={drawing} backgroundUri={shot} onCancel={() => setDrawing(false)} onDone={(uri) => { setDrawing(false); onShot(uri); }} />
    </Modal>
  );
}

const makeStyles = ({ ink, paper, well, faint }) => StyleSheet.create({
  sheet: { flex: 1, backgroundColor: paper, padding: 16, gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, side: { minWidth: 64 },
  title: { color: ink, fontSize: 17, fontWeight: '600' }, action: { color: ink, fontSize: 16 },
  card: { height: 300, borderRadius: 18, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: well },
  pick: { height: 120, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, shot: { flex: 1 },
  badge: { position: 'absolute', left: 10, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)' },
  badgeText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  clear: { position: 'absolute', top: 10, right: 10, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },
  note: { minHeight: 110, padding: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: well, color: ink, fontSize: 16, lineHeight: 22, textAlignVertical: 'top' },
  send: { height: 52, borderRadius: 14, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: well },
  sendReady: { backgroundColor: ink }, sendText: { color: faint, fontSize: 17, fontWeight: '600' }, sendTextReady: { color: paper },
});
