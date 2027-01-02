import { useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import { PersonAvatar } from './contacts';
import { Redact, tap, useTheme } from './chatTheme';
import { formatAudioDuration } from './audioPlayback';
import { pickInitialShareTarget } from './shareIntent';
import { isGroupId } from './data/schema';

import { COMPONENT_COLORS } from './themeTokens.js';
const label = (p, redact) => (redact ? '••' : p?.firstName || p?.id || '');

/** "Send to which chat?" sheet for content shared from iOS Share Sheet or Android Share Intent. */
export function ShareTargetSheet({ payload, contacts = [], onSendToTarget, onCancel }) {
  const { styles, ink, quiet, faint, placeholder, mode } = useTheme(makeStyles);
  const redact = useContext(Redact);
  const initialTarget = useMemo(
    () => pickInitialShareTarget(payload?.preselectedChatId, contacts),
    [payload?.preselectedChatId, contacts],
  );
  const [selectedId, setSelectedId] = useState(initialTarget?.id || null);
  const [caption, setCaption] = useState(payload?.text || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setSelectedId(initialTarget?.id || null);
    setCaption(payload?.text || '');
    setError('');
    setBusy(false);
  }, [payload, initialTarget?.id]);

  if (!payload) return null;

  const sortedContacts = useMemo(() => {
    if (!initialTarget) return contacts;
    return [initialTarget, ...contacts.filter((c) => c.id !== initialTarget.id)];
  }, [contacts, initialTarget]);

  const target = contacts.find((c) => c.id === selectedId) || null;
  const hasSendable = Boolean(caption.trim() || payload.photos?.length || payload.audioFiles?.length);
  const canSend = Boolean(!busy && target && hasSendable);

  const confirmSend = async () => {
    if (!canSend) return;
    setBusy(true);
    setError('');
    try {
      const ok = await onSendToTarget(target, { ...payload, text: caption.trim() });
      if (ok === false) setError('Could not send shared content. Try again.');
    } catch {
      setError('Could not send shared content. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable testID="share-sheet-backdrop" accessibilityLabel="Cancel share" onPress={onCancel} style={styles.scrim} />
      <View testID="share-target-sheet" style={styles.card}>
        <View style={styles.head}>
          <Text style={styles.title}>Send to chat</Text>
          <Pressable testID="share-sheet-close" accessibilityRole="button" accessibilityLabel="Cancel" onPress={onCancel} hitSlop={10} style={tap()}>
            <Feather name="x" size={20} color={quiet} />
          </Pressable>
        </View>

        {payload.photos?.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbRow}>
            {payload.photos.map((p, i) => (
              <Image key={`${p.uri}-${i}`} source={{ uri: p.uri }} style={styles.thumb} />
            ))}
          </ScrollView>
        ) : null}

        {payload.audioFiles?.length ? (
          <View style={styles.fileList}>
            {payload.audioFiles.map((f, i) => (
              <View key={`${f.uri}-${i}`} style={styles.fileChip}>
                <Feather name="music" size={15} color={ink} />
                <Text numberOfLines={1} ellipsizeMode="middle" style={styles.fileName}>{f.name}</Text>
                {f.duration ? <Text style={styles.fileDur}>{formatAudioDuration(f.duration)}</Text> : null}
              </View>
            ))}
          </View>
        ) : null}

        {payload.unsupportedFiles?.length ? (
          <Text testID="share-unsupported-note" style={styles.warn}>
            {payload.unsupportedFiles[0].reason}
          </Text>
        ) : null}

        <TextInput
          testID="share-caption-input"
          value={caption}
          onChangeText={setCaption}
          placeholder="Add a message…"
          placeholderTextColor={placeholder}
          keyboardAppearance={mode}
          multiline
          style={styles.caption}
        />

        {sortedContacts.length ? (
          <ScrollView style={styles.list} contentContainerStyle={styles.listIn} keyboardShouldPersistTaps="handled">
            {sortedContacts.map((c) => {
              const on = c.id === selectedId;
              return (
                <Pressable
                  key={c.id}
                  testID={'share-pick-' + c.id}
                  accessibilityRole="radio"
                  accessibilityLabel={label(c, redact)}
                  accessibilityState={{ selected: on }}
                  onPress={() => setSelectedId(c.id)}
                  style={tap(styles.person, on && styles.personOn)}
                >
                  <PersonAvatar id={c.id} name={c.firstName} uri={isGroupId(c.id) ? null : c.avatar} size={36} />
                  <Text numberOfLines={1} style={styles.personName}>{label(c, redact)}</Text>
                  <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? ink : quiet} />
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <Text style={styles.hint}>Add a contact first to send shared items.</Text>
        )}

        {error ? <Text style={styles.warn}>{error}</Text> : null}

        <View style={styles.actions}>
          <Pressable testID="share-cancel" accessibilityRole="button" onPress={onCancel} style={tap(styles.btn, styles.grow)}>
            <Text style={styles.btnText}>Cancel</Text>
          </Pressable>
          <Pressable
            testID="share-send"
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            onPress={confirmSend}
            style={tap(styles.btn, styles.grow, canSend && styles.btnOn)}
          >
            {busy ? <ActivityIndicator size="small" color={canSend ? styles.onText.color : faint} /> : <Text style={[styles.btnText, canSend ? styles.onText : { color: faint }]}>Send</Text>}
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ ink, paper, quiet, mode }) => StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: mode === 'dark' ? 'rgba(0,0,0,0.58)' : 'rgba(15,23,42,0.34)' },
  card: {
    marginHorizontal: 20,
    marginVertical: 'auto',
    maxHeight: '82%',
    borderRadius: 24,
    padding: 18,
    gap: 12,
    backgroundColor: paper,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: ink, fontSize: 18, fontWeight: '600' },
  thumbRow: { gap: 8, paddingVertical: 2 },
  thumb: { width: 64, height: 64, borderRadius: 12 },
  fileList: { gap: 6 },
  fileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
  },
  fileName: { flex: 1, color: ink, fontSize: 14 },
  fileDur: { color: quiet, fontSize: 12, fontVariant: ['tabular-nums'] },
  caption: {
    color: ink,
    fontSize: 15,
    lineHeight: 20,
    maxHeight: 88,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.05)',
  },
  list: { maxHeight: 220 },
  listIn: { gap: 4 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 14 },
  personOn: { backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.06)' },
  personName: { flex: 1, color: ink, fontSize: 16 },
  hint: { color: quiet, fontSize: 14, paddingVertical: 8 },
  warn: { color: COMPONENT_COLORS.error, fontSize: 13, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 2 },
  grow: { flex: 1 },
  btn: {
    minHeight: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.07)',
  },
  btnOn: { backgroundColor: ink },
  btnText: { color: ink, fontSize: 15, fontWeight: '600' },
  onText: { color: paper },
});
