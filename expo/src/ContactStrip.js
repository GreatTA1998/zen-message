import { useContext, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';import { PlusIcon } from './OutlineIcons';import { PersonAvatar } from './contacts';
import { starKind } from './notifications/policy';
import { normalizeCode } from './people';
import { Redact, useTheme, tap } from './chatTheme';

export function ContactStrip({ contacts, selectedContactId, panel, mode, unread = {}, onPick, onHold, onToggleAdd }) {
  const { styles, ink, paper } = useTheme(makeStyles), redact = useContext(Redact), cells = useRef({});
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.contacts} testID="contact-strip">
      {contacts.map((item) => {
        const id = normalizeCode(item.id);
        const selected = id === selectedContactId, on = panel !== 'add' && panel !== 'group' && selected;
        const pending = item.status === 'pending-in' || item.status === 'pending-out';
        const override = !!item.notifyAll;
        const star = starKind({ mode, override, pending });
        const toggles = panel === 'chat' && selected && !pending, name = redact ? '••' : item.firstName || item.id;
        const glow = unread[id] ? styles.avatarHalo : null;
        return (
          <Pressable key={item.id} ref={(r) => { cells.current[id] = r; }} testID={`contact-${item.id}`} accessibilityRole="button" accessibilityLabel={override ? `${name}, getting all notifications` : name} accessibilityHint={toggles ? `Turns all notifications ${override ? 'off' : 'on'}` : undefined} accessibilityState={{ selected: (panel === 'chat' || panel === 'request') && selected }} onPress={() => onPick(item)} onLongPress={() => (cells.current[id] ? cells.current[id].measureInWindow((x, y, width, height) => onHold(item, { x, y, width, height })) : onHold(item, null))} style={tap([styles.contact])}>
            <View>
              {unread[id] ? <View testID={'unread-' + item.id} style={[styles.unreadBadge, { backgroundColor: ink }]} importantForAccessibility="no"><Text style={[styles.unreadText, { color: paper }]}>{unread[id] > 99 ? '99+' : unread[id]}</Text></View> : null}
              <PersonAvatar id={id} name={item.firstName} uri={item.avatar} size={54} dashed={pending} style={glow} />
              {star ? <View testID={'notify-star-' + item.id} style={styles.contactStar} importantForAccessibility="no"><MaterialCommunityIcons name="bell-ring" size={20} color={star === 'override' ? '#b3261e' : '#E5A00D'} /></View> : null}
            </View>
            <Text numberOfLines={1} style={[styles.contactLabel, !on && styles.contactLabelOff]}>{name}</Text>
            {on ? <View testID={'contact-indicator-' + item.id} pointerEvents="none" style={[styles.contactMark, { backgroundColor: ink }]} /> : null}
          </Pressable>
        );
      })}
      <Pressable testID="add-person" accessibilityRole="button" accessibilityLabel="new contact" accessibilityState={{ selected: panel === 'add' || panel === 'group' }} onPress={onToggleAdd} style={tap([styles.contact])}>
        <View style={styles.plus}>
          <PlusIcon size={24} color={ink} />
        </View>
        <Text numberOfLines={1} style={[styles.contactLabel, panel !== 'add' && panel !== 'group' && styles.contactLabelOff]}>new contact</Text>
        {panel === 'add' || panel === 'group' ? <View pointerEvents="none" style={[styles.contactMark, { backgroundColor: ink }]} /> : null}
      </Pressable>
    </ScrollView>
  );
}
const makeStyles = ({ ink, quiet, band }) => StyleSheet.create({
  contacts: { paddingHorizontal: 14, paddingTop: 4, gap: 12 },
  contact: { alignItems: 'center', minWidth: 56, paddingHorizontal: 2, paddingBottom: 9 },
  contactMark: { position: 'absolute', bottom: 3, width: 22, height: 3, borderRadius: 1.5 },
  contactStar: { position: 'absolute', top: 0, right: -5 },
  unreadBadge: { position: 'absolute', zIndex: 1, top: -3, left: -3, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' }, unreadText: { fontSize: 10, lineHeight: 12, fontWeight: '700' },
  avatarHalo: { shadowColor: '#3f9a6e', shadowOpacity: 0.5, shadowRadius: 9, shadowOffset: { width: 0, height: 0 } },
  contactLabel: { marginTop: 5, color: ink, fontSize: 11, lineHeight: 14, fontWeight: '600', textAlign: 'center' }, contactLabelOff: { color: quiet, fontWeight: '400' },
  plus: { width: 54, height: 54, borderRadius: 27, backgroundColor: band, alignItems: 'center', justifyContent: 'center' },
});