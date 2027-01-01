import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Updates from 'expo-updates';
import { useTheme, tap } from './chatTheme';
import { collection, firestoreDb, getDocs, limit, orderBy, query } from './data/firebase';
import { historyDateLabel, historyForDevice, toEntry } from './updateHistory.js';

async function loadHistory() {
  const snap = await getDocs(query(collection(firestoreDb(), 'appUpdates'), orderBy('createdAt', 'desc'), limit(400)));
  return snap.docs.map((d) => toEntry(d.id, d.data())).filter(Boolean);
}

/** "Update history" page sheet from the profile menu: past updates for this device, newest first. */
export function UpdateHistorySheet({ visible, onClose }) {
  const [state, setState] = useState({ loading: true, rows: [], error: false });
  const { styles, quiet } = useTheme(makeStyles), insets = useSafeAreaInsets();
  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: false }));
    loadHistory().then(
      (entries) => {
        if (!alive) return;
        const rows = historyForDevice(entries, {
          platform: Platform.OS,
          runtimeVersion: Updates.runtimeVersion,
          updateId: Updates.updateId,
          embedded: Boolean(Updates.isEmbeddedLaunch),
          runningCreatedAt: Updates.createdAt,
        });
        setState({ loading: false, rows, error: false });
      },
      () => { if (alive) setState({ loading: false, rows: [], error: true }); },
    );
    return () => { alive = false; };
  }, [visible]);
  const empty = Platform.OS === 'web' ? 'Updates install with the app on iPhone and Android.' : 'No updates yet.';
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View testID="update-history" style={[styles.sheet, { paddingTop: Platform.OS === 'android' ? 16 + insets.top : 16, paddingBottom: insets.bottom }]}>
        <View style={styles.head}>
          <View style={styles.side} />
          <Text style={styles.title}>Update history</Text>
          <Pressable testID="update-history-done" accessibilityRole="button" accessibilityLabel="Done" onPress={onClose} hitSlop={8} style={tap([styles.side, { alignItems: 'flex-end' }])}><Text style={[styles.action, { fontWeight: '600' }]}>Done</Text></Pressable>
        </View>
        {state.loading ? <ActivityIndicator style={{ marginTop: 32 }} color={quiet} /> : (
          <FlatList
            testID="update-history-list"
            data={state.rows}
            keyExtractor={(r) => r.groupId}
            contentContainerStyle={styles.list}
            ListEmptyComponent={<Text testID="update-history-empty" style={styles.empty}>{state.error ? "Couldn't load update history. Try again later." : empty}</Text>}
            renderItem={({ item, index }) => (
              <View>
                {index > 0 ? <View style={styles.rule} /> : null}
                <View testID={'update-history-' + item.groupId} style={styles.row}>
                <View style={styles.meta}>
                  <Text style={styles.date}>{historyDateLabel(item.createdAt)}</Text>
                  {item.marker ? (
                    <View style={[styles.marker, item.marker === 'current' && styles.markerCurrent]}>
                      <Text style={[styles.markerText, item.marker === 'current' && styles.markerTextCurrent]}>{item.marker === 'current' ? 'Current' : 'Available'}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.message}>{item.message}</Text>
                </View>
              </View>
            )}
          />
        )}
      </View>
    </Modal>
  );
}

const makeStyles = ({ ink, paper, quiet, faint, band }) => StyleSheet.create({
  sheet: { flex: 1, backgroundColor: paper, paddingHorizontal: 20 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 8 },
  side: { minWidth: 64 },
  title: { color: ink, fontSize: 17, fontWeight: '600' },
  action: { color: ink, fontSize: 16 },
  list: { paddingBottom: 24 },
  row: { paddingVertical: 13, gap: 3 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: faint, opacity: 0.4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  date: { color: quiet, fontSize: 13, lineHeight: 17 },
  marker: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: 8, backgroundColor: band },
  markerCurrent: { backgroundColor: ink },
  markerText: { color: quiet, fontSize: 11, lineHeight: 15, fontWeight: '600' },
  markerTextCurrent: { color: paper },
  message: { color: ink, fontSize: 16, lineHeight: 21 },
  empty: { color: quiet, fontSize: 15, textAlign: 'center', marginTop: 40 },
});
