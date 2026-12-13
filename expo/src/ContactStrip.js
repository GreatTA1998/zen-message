import { useContext } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StarIcon, STAR_GOLD } from './StarIcon';import { PersonAvatar } from './contacts';
import { starKind } from './notifications/policy';
import { contactUnread } from './delivery';
import { normalizeCode } from './people';
import { Redact, useTheme, tap } from './chatTheme';

export function ContactStrip({ contacts, selectedContactId, panel, mode, pendingNotify, openedAt, messages, onPick, onToggleAdd }) {
  const { styles } = useTheme(makeStyles), redact = useContext(Redact);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.contacts} testID="contact-strip">
      {contacts.map((item) => {
        const id = normalizeCode(item.id);
        const selected = id === selectedContactId, on = panel !== 'add' && selected;
        const pending = item.status === 'pending-in' || item.status === 'pending-out';
        const override = pendingNotify?.id === item.id ? pendingNotify.on : !!item.notifyAll;
        const star = starKind({ mode, override, pending });
        const toggles = panel === 'chat' && selected && !pending, name = redact ? '••' : item.firstName || item.id;
        const glow = openedAt && !pending && !selected && contactUnread(messages, id, openedAt[id]) ? styles.avatarHalo : null;
        return (
          <Pressable key={item.id} testID={`contact-${item.id}`} accessibilityRole="button" accessibilityLabel={override ? `${name}, getting all notifications` : name} accessibilityHint={toggles ? `Turns all notifications ${override ? 'off' : 'on'}` : undefined} accessibilityState={{ selected: (panel === 'chat' || panel === 'request') && selected }} onPress={() => onPick(item)} style={tap([styles.contact, on && styles.contactOn])}>
            <View>
              <PersonAvatar id={id} name={redact ? '•' : item.firstName} uri={redact ? null : item.avatar} size={54} dashed={pending} style={glow} />
              {star ? <View testID={`notify-star-${item.id}`} style={[styles.contactStar, styles.starRing]} importantForAccessibility="no"><View style={[styles.starBadge, { backgroundColor: star === 'override' ? '#b3261e' : STAR_GOLD }]}><StarIcon size={13} color="#fff" /></View></View> : null}
            </View>
            <Text numberOfLines={1} style={[styles.contactLabel, !on && styles.contactLabelOff]}>{name}</Text>
          </Pressable>
        );
      })}
      <Pressable testID="add-person" accessibilityRole="button" accessibilityLabel="new contact" accessibilityState={{ selected: panel === 'add' }} onPress={onToggleAdd} style={tap([styles.contact, panel === 'add' && styles.contactOn])}>
        <View style={styles.plus}>
          <Text style={styles.plusMark}>+</Text>
        </View>
        <Text numberOfLines={1} style={[styles.contactLabel, panel !== 'add' && styles.contactLabelOff]}>new contact</Text>
      </Pressable>
    </ScrollView>
  );
}
const makeStyles = ({ ink, quiet, band }) => StyleSheet.create({
  contacts: { paddingHorizontal: 14, paddingTop: 2, gap: 12 },
  contact: { alignItems: 'center', minWidth: 56, paddingHorizontal: 2, paddingBottom: 8, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  contactOn: { borderBottomColor: ink },
  contactStar: { position: 'absolute', top: -6, right: -6 },
  starRing: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  starBadge: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  avatarHalo: { shadowColor: '#3f9a6e', shadowOpacity: 0.5, shadowRadius: 9, shadowOffset: { width: 0, height: 0 } },
  contactLabel: { marginTop: 4, color: ink, fontSize: 11, lineHeight: 14, fontWeight: '600', textAlign: 'center' }, contactLabelOff: { color: quiet, fontWeight: '400' },
  plus: { width: 54, height: 54, borderRadius: 27, backgroundColor: band, alignItems: 'center', justifyContent: 'center' },
  plusMark: { color: ink, fontSize: 32, lineHeight: 34 },
});