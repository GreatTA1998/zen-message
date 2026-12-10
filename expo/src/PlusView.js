import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { ink, paper } from './chatTheme';
import { CODE_LENGTH, isLookupCode, normalizeCode } from './people';

/** New IDs are 2 digits; legacy letter IDs are 3 chars until migration. */
const LOOKUP_MAX = 3;
const typeCode = (value) => normalizeCode(value).replace(/[^0-9A-Z]/g, '').slice(0, LOOKUP_MAX);

export function PlusView({ code, onLookup, onAdd }) {
  const [value, setValue] = useState('');
  const [status, setStatus] = useState('');
  const normalized = typeCode(value);
  const ready = isLookupCode(normalized) && normalized !== normalizeCode(code);

  useEffect(() => {
    if (!normalized) { setStatus(''); return undefined; }
    if (normalized.length < CODE_LENGTH) { setStatus(''); return undefined; }
    if (!isLookupCode(normalized)) { setStatus('Enter a 2-digit or 3-letter ID.'); return undefined; }
    if (normalized === normalizeCode(code)) { setStatus('That is your ID.'); return undefined; }
    let alive = true;
    setStatus('…');
    const handle = setTimeout(() => {
      Promise.resolve(onLookup(normalized)).then((result) => {
        if (!alive) return;
        setStatus(result?.found ? (result.name || normalized) : (result?.error || 'No one has that ID.'));
      }, () => { if (alive) setStatus('Could not look up that ID.'); });
    }, 120);
    return () => { alive = false; clearTimeout(handle); };
  }, [normalized, onLookup, code]);

  return (
    <View style={styles.screen}>
      <View style={styles.body}>
        <Text style={styles.title}>Add contact by ID</Text>
        <View style={styles.row}>
          <TextInput
            testID="person-code"
            value={value}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={LOOKUP_MAX}
            onChangeText={(next) => setValue(typeCode(next))}
            placeholder="ID"
            placeholderTextColor="#8a8a8a"
            style={styles.input}
          />
          <Text testID="person-lookup" numberOfLines={1} style={styles.lookup}>{status}</Text>
        </View>
        <Pressable testID="add-code" accessibilityRole="button" accessibilityLabel="ADD" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={async () => {
          if (!ready) return;
          setStatus('…');
          const err = await onAdd(normalized);
          if (err) setStatus(err);
        }} style={[styles.add, ready && styles.addReady]}>
          <Text style={[styles.addText, ready && styles.addTextReady]}>ADD</Text>
        </Pressable>
        <View style={styles.own}>
          <Text style={styles.title}>Your ID</Text>
          <View style={styles.share}>
            <Text testID="my-code" selectable style={styles.code}>{code}</Text>
            <Pressable testID="copy-code" accessibilityRole="button" accessibilityLabel="Copy your ID" onPress={() => Clipboard.setStringAsync(code)} style={styles.copy}>
              <Feather name="copy" size={22} color={ink} />
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', backgroundColor: paper },
  body: { padding: 20, gap: 12 },
  title: { color: ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  row: { height: 44, flexDirection: 'row', alignItems: 'stretch', gap: 12 },
  input: { flex: 1, borderWidth: 1, borderColor: ink, borderRadius: 8, paddingHorizontal: 14, fontSize: 24, letterSpacing: 3, color: ink },
  lookup: { flex: 1, color: ink, fontSize: 18, lineHeight: 24 },
  add: { minHeight: 48, borderWidth: 1, borderColor: '#bdbdbd', alignItems: 'center', justifyContent: 'center' },
  addReady: { backgroundColor: ink, borderColor: ink },
  addText: { color: '#9a9a9a', fontSize: 17, letterSpacing: 1 },
  addTextReady: { color: paper },
  own: { marginTop: 36, gap: 8 },
  share: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  code: { color: ink, fontSize: 40, letterSpacing: 4, fontVariant: ['tabular-nums'] },
  copy: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
});
