import { useContext, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PersonAvatar } from './contacts';
import { Toggle } from './Toggle';
import { replySoonAction } from './data/willReplySoon';
import { Redact, useTheme, tap } from './chatTheme';

export const GROUP_CAP = 12;
const label = (p, redact) => (redact ? '••' : p?.firstName || p?.id || '');
const groupError = (e) => ({ not_a_contact: 'Only your contacts can be added.', group_full: 'Groups hold up to 12 people.', name_required: 'Give the group a name.' }[e?.message] || 'Could not save the group. Try again.');

/** Active 1:1 contacts as checkable rows; the one picker for New group and Add member. */
function MemberPicker({ candidates, picked, onToggle, room }) {
  const { styles, quiet, ink } = useTheme(makeStyles), redact = useContext(Redact);
  if (!candidates.length) return <Text style={styles.hint}>Everyone you can add is already here.</Text>;
  return (
    <ScrollView style={styles.list} contentContainerStyle={styles.listIn} keyboardShouldPersistTaps="handled">
      {candidates.map((p) => {
        const on = picked.includes(p.id), full = !on && picked.length >= room;
        return (
          <Pressable key={p.id} testID={'pick-' + p.id} accessibilityRole="checkbox" accessibilityLabel={label(p, redact)} accessibilityState={{ checked: on, disabled: full }} disabled={full} onPress={() => onToggle(p.id)} style={tap(styles.person, full && styles.dim)}>
            <PersonAvatar id={p.id} name={p.firstName} uri={p.avatar} size={36} />
            <Text numberOfLines={1} style={styles.personName}>{label(p, redact)}</Text>
            <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? ink : quiet} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const toggleIn = (set) => (id) => set((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

/** "+ new contact" → New group: name it, pick from your active contacts (up to 11 others), create. */
export function GroupCreate({ contacts, onCreate }) {
  const [name, setName] = useState(''), [picked, setPicked] = useState([]), [status, setStatus] = useState(''), [busy, setBusy] = useState(false), { styles, faint, placeholder, mode } = useTheme(makeStyles);
  const ok = !busy && name.trim().length > 0 && picked.length > 0;
  const create = async () => {
    if (!ok) return;
    setBusy(true); setStatus('…');
    try { await onCreate({ name: name.trim(), add: picked }); } catch (e) { console.warn('[groups]', e?.code || e); setStatus(groupError(e)); } finally { setBusy(false); }
  };
  return (
    <View testID="group-create" style={styles.panel}>
      <Text style={styles.title}>New group</Text>
      <View style={styles.row}>
        <TextInput testID="group-name" value={name} onChangeText={(t) => setName(t.slice(0, 40))} placeholder="Group name" placeholderTextColor={placeholder} keyboardAppearance={mode} returnKeyType="done" style={[styles.input, styles.grow]} />
        <Pressable testID="group-create-confirm" accessibilityRole="button" accessibilityLabel="Create group" accessibilityState={{ disabled: !ok }} disabled={!ok} onPress={create} style={tap(styles.btn, ok && styles.btnOn)}><Text style={[styles.text, ok ? styles.onText : { color: faint }]}>Create</Text></Pressable>
      </View>
      <Text testID="group-status" numberOfLines={1} style={styles.hint}>{status || (picked.length ? picked.length + 1 + ' people, you included' : 'Pick who is in it')}</Text>
      <MemberPicker candidates={contacts} picked={picked} onToggle={toggleIn(setPicked)} room={GROUP_CAP - 1} />
    </View>
  );
}

/** Long-press a group in the strip: who is in it, the notify override, and Add member (from your active contacts). */
export function GroupProfile({ group, people, me, contacts, notifyOn, onNotify, replyLater, onReplyLater, onAdd, onArchive, onReport, onLeave, onClose }) {
  const [adding, setAdding] = useState(false), [picked, setPicked] = useState([]), [status, setStatus] = useState(''), [busy, setBusy] = useState(false), { styles, faint } = useTheme(makeStyles), redact = useContext(Redact);
  const members = [...(group.members || [])].sort((a, b) => (b === me) - (a === me)), candidates = contacts.filter((c) => !members.includes(c.id)), room = GROUP_CAP - members.length, ok = !busy && picked.length > 0;
  const add = async () => {
    if (!ok) return;
    setBusy(true); setStatus('…');
    try { await onAdd(picked); setAdding(false); setPicked([]); setStatus(''); } catch (e) { console.warn('[groups]', e?.code || e); setStatus(groupError(e)); } finally { setBusy(false); }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable testID="group-sheet-backdrop" accessibilityLabel="Close" onPress={onClose} style={styles.scrim} />
      <View testID="group-profile" style={styles.card}>
        <View style={styles.head}>
          <PersonAvatar id={group.id} name={group.firstName} size={56} />
          <View style={styles.grow}><Text numberOfLines={1} style={styles.title}>{label(group, redact)}</Text><Text style={styles.hint}>{members.length} people</Text></View>
        </View>
        {adding ? (
          <>
            <MemberPicker candidates={candidates} picked={picked} onToggle={toggleIn(setPicked)} room={room} />
            {status ? <Text testID="group-status" style={styles.hint}>{status}</Text> : null}
            <View style={styles.actions}>
              <Pressable testID="group-add-cancel" accessibilityRole="button" onPress={() => { setAdding(false); setPicked([]); setStatus(''); }} style={tap(styles.btn, styles.grow)}><Text style={styles.text}>Cancel</Text></Pressable>
              <Pressable testID="group-add-confirm" accessibilityRole="button" accessibilityLabel="Add to group" accessibilityState={{ disabled: !ok }} disabled={!ok} onPress={add} style={tap(styles.btn, styles.grow, ok && styles.btnOn)}><Text style={[styles.text, ok ? styles.onText : { color: faint }]}>Add</Text></Pressable>
            </View>
          </>
        ) : (
          <>
            <ScrollView style={styles.list} contentContainerStyle={styles.listIn}>
              {members.map((id) => (
                <View key={id} testID={'member-' + id} style={styles.person}>
                  <PersonAvatar id={id} name={people[id]?.firstName} uri={people[id]?.avatar} size={36} />
                  <Text numberOfLines={1} style={styles.personName}>{label({ id, ...people[id] }, redact)}</Text>
                </View>
              ))}
            </ScrollView>
            <Toggle testID="group-notify" label="Every message notifies me" icon="bell" value={notifyOn} onChange={onNotify} text="Every message notifies me" textStyle={styles.toggleText} />
            {onReplyLater ? <Toggle testID="group-reply-later" label={replySoonAction(replyLater).label} icon={replyLater ? 'close-circle-outline' : 'time-outline'} value={replyLater === true} onChange={onReplyLater} text={replySoonAction(replyLater).label} textStyle={styles.toggleText} /> : null}
            {room > 0 && candidates.length ? <Pressable testID="group-add-member" accessibilityRole="button" onPress={() => setAdding(true)} style={tap(styles.btn)}><Text style={styles.text}>Add member</Text></Pressable> : room > 0 ? null : <Text style={styles.hint}>This group is full (12).</Text>}
            {onArchive ? <Pressable testID="group-archive" accessibilityRole="button" accessibilityLabel="Archive group" onPress={onArchive} style={tap(styles.btn)}><Text style={styles.text}>Archive</Text></Pressable> : null}
            <View style={styles.actions}>
              <Pressable testID="group-report" accessibilityRole="button" accessibilityLabel="Report group" onPress={onReport} style={tap(styles.btn, styles.grow)}><Text style={styles.alertText}>Report</Text></Pressable>
              <Pressable testID="group-leave" accessibilityRole="button" accessibilityLabel="Leave group" onPress={onLeave} style={tap(styles.btn, styles.grow)}><Text style={styles.alertText}>Leave</Text></Pressable>
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}

const makeStyles = ({ ink, paper, well, quiet, alert }) => StyleSheet.create({
  panel: { flex: 1, width: '100%', padding: 20, gap: 12, backgroundColor: paper },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.35)' },
  card: { position: 'absolute', top: 110, left: 24, right: 24, maxHeight: '75%', padding: 20, gap: 14, borderRadius: 24, borderCurve: 'continuous', backgroundColor: paper },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: ink, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  hint: { color: quiet, fontSize: 14, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 }, grow: { flex: 1 },
  input: { height: 46, paddingHorizontal: 14, borderRadius: 12, borderCurve: 'continuous', backgroundColor: well, color: ink, fontSize: 16 },
  list: { flexGrow: 0, flexShrink: 1 }, listIn: { gap: 4 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }, dim: { opacity: 0.4 },
  personName: { flex: 1, color: ink, fontSize: 16, lineHeight: 21 },
  alertText: { color: alert, fontSize: 16, lineHeight: 21, fontWeight: '600' },
  toggleText: { fontSize: 15, fontWeight: '500' },
  actions: { flexDirection: 'row', gap: 10 },
  text: { color: ink, fontSize: 16, lineHeight: 21, fontWeight: '600' }, onText: { color: paper },
  btn: { minWidth: 84, height: 46, paddingHorizontal: 18, borderRadius: 12, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: well },
  btnOn: { backgroundColor: ink },
});
