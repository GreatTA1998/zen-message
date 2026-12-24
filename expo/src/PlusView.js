import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useTheme, tap } from './chatTheme';
import { CODE_LENGTH, LOOKUP_MAX, isLookupCode, normalizeCode } from './people';

/** Digits up to LOOKUP_MAX; paste of a 3-letter legacy code still accepted. */
const typeCode = (value) => {
  const raw = normalizeCode(value).replace(/[^0-9A-Z]/g, '');
  if (!raw || /^\d+$/.test(raw)) return raw.slice(0, LOOKUP_MAX);
  return raw.slice(0, 3);
};

export function PlusView({ code, onLookup, onAdd, onNewGroup }) {
  const [value, setValue] = useState(''), [adding, setAdding] = useState(false), addingRef = useRef(false);
  const [status, setStatus] = useState(''), { ink, faint, placeholder, mode, styles } = useTheme(makeStyles);
  const normalized = typeCode(value);
  const ready = isLookupCode(normalized) && normalized !== normalizeCode(code);

  useEffect(() => {
    if (normalized.length < CODE_LENGTH) { setStatus(''); return undefined; }
    if (!isLookupCode(normalized)) { setStatus('Enter a numeric or 3-letter ID.'); return undefined; }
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
        <Text style={styles.title}>Add someone by their ID</Text>
        <View style={styles.row}>
          <TextInput
            testID="person-code" value={value} onChangeText={(next) => setValue(typeCode(next))} maxLength={LOOKUP_MAX} style={styles.input}
            autoCapitalize="characters" autoCorrect={false} keyboardType="number-pad" textContentType="none" clearButtonMode="while-editing"
            placeholder="ID" placeholderTextColor={placeholder} keyboardAppearance={mode}
          />
          <Pressable testID="add-code" accessibilityRole="button" accessibilityLabel="ADD" accessibilityState={{ disabled: !ready || adding, busy: adding }} disabled={!ready || adding} onPress={async () => {
            if (!ready || addingRef.current) return;
            addingRef.current = true;
            setAdding(true);
            try {
              const err = await onAdd(normalized);
              if (err) setStatus(err);
            } finally {
              addingRef.current = false;
              setAdding(false);
            }
          }} style={tap(styles.add, ready && styles.addReady)}>
            <Text style={[styles.addText, ready && styles.addTextReady]}>{adding ? 'Adding…' : 'Add'}</Text>
          </Pressable>
        </View>
        <Text testID="person-lookup" numberOfLines={1} style={styles.lookup}>{status}</Text>
        {onNewGroup ? <Pressable testID="new-group" accessibilityRole="button" accessibilityLabel="New group" onPress={onNewGroup} style={tap(styles.add, styles.group)}><Feather name="users" size={18} color={ink} /><Text style={[styles.addText, { color: ink }]}>New group</Text></Pressable> : null}
        <View style={styles.own}>
          <Text style={styles.title}>Your ID</Text>
          <View style={styles.share}>
            <Text testID="my-code" selectable style={styles.code}>{code}</Text>
            <Pressable testID="copy-code" accessibilityRole="button" accessibilityLabel="Copy your ID" onPress={() => Clipboard.setStringAsync(code)} style={tap(styles.copy)}>
              <Feather name="copy" size={22} color={ink} />
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const makeStyles = ({ ink, paper, faint, quiet, well }) => StyleSheet.create({
  screen: { flex: 1, width: '100%', backgroundColor: paper },
  body: { padding: 20, gap: 12 },
  title: { color: ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { width: 168, height: 52, paddingHorizontal: 16, paddingVertical: 0, borderRadius: 14, borderCurve: 'continuous', backgroundColor: well, fontSize: 22, letterSpacing: 2, color: ink, fontVariant: ['tabular-nums'], textAlignVertical: 'center' },
  lookup: { minHeight: 22, color: quiet, fontSize: 16, lineHeight: 22 },
  add: { minWidth: 84, height: 52, paddingHorizontal: 20, borderRadius: 14, borderCurve: 'continuous', backgroundColor: well, alignItems: 'center', justifyContent: 'center' },
  addReady: { backgroundColor: ink }, group: { alignSelf: 'flex-start', flexDirection: 'row', gap: 8, marginTop: 8 },
  addText: { color: faint, fontSize: 17, fontWeight: '600' },
  addTextReady: { color: paper },
  own: { marginTop: 36, gap: 8 },
  share: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  code: { color: ink, fontSize: 40, letterSpacing: 4, fontVariant: ['tabular-nums'] },
  copy: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
});
