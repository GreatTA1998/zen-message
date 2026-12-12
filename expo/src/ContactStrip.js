import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { PersonAvatar } from './contacts';
import { starColor, starKind } from './notifications/policy';
import { contactUnread } from './delivery';
import { normalizeCode } from './people';
import { web, side, useTheme, tap } from './chatTheme';
import { GlassPill } from './GlassPill';

export function ContactStrip({ contacts, selectedContactId, panel, mode, pendingNotify, openedAt, messages, chrome, stripH = 0, onPick, onToggleAdd, onLayout }) {
  const { styles } = useTheme(makeStyles), slide = useAnimatedStyle(() => ({ transform: [{ translateY: -stripH * (chrome?.value ?? 0) }] }));
  return (
    <Animated.View onLayout={onLayout} style={[styles.pill, web && { left: side, right: side }, slide]}><GlassPill style={styles.glass}><ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.contacts} testID="contact-strip">
      {contacts.map((item) => {
        const id = normalizeCode(item.id);
        const selected = id === selectedContactId;
        const pending = item.status === 'pending-in' || item.status === 'pending-out';
        const override = pendingNotify?.id === item.id ? pendingNotify.on : !!item.notifyAll;
        const star = starKind({ mode, override, pending });
        const toggles = panel === 'chat' && selected && !pending, name = item.firstName || item.id;
        const glow = openedAt && !pending && !selected && contactUnread(messages, id, openedAt[id]) ? styles.avatarHalo : null;
        return (
          <Pressable key={item.id} testID={`contact-${item.id}`} accessibilityRole="button" accessibilityLabel={override ? `${name}, getting all notifications` : name} accessibilityHint={toggles ? `Turns all notifications ${override ? 'off' : 'on'}` : undefined} accessibilityState={{ selected: (panel === 'chat' || panel === 'request') && selected }} onPress={() => onPick(item)} style={tap(styles.contact)}>
            <View>
              <PersonAvatar id={id} name={item.firstName} uri={item.avatar} size={54} dashed={pending} style={[panel !== 'add' && selected && styles.circleOn, glow]} />
              {star ? <Ionicons testID={`notify-star-${item.id}`} name="star" size={22} color={starColor(star)} style={styles.contactStar} importantForAccessibility="no" /> : null}
            </View>
            <Text numberOfLines={1} style={styles.contactLabel}>{name}</Text>
          </Pressable>
        );
      })}
      <Pressable testID="add-person" accessibilityRole="button" accessibilityLabel="new contact" accessibilityState={{ selected: panel === 'add' }} onPress={onToggleAdd} style={tap(styles.contact)}>
        <View style={[styles.plus, panel === 'add' && styles.circleOn]}>
          <Text style={styles.plusMark}>+</Text>
        </View>
        <Text numberOfLines={1} style={styles.contactLabel}>new contact</Text>
      </Pressable>
    </ScrollView></GlassPill></Animated.View>
  );
}

const makeStyles = ({ ink }) => StyleSheet.create({
  pill: { position: 'absolute', top: 8, left: 12, right: 12, zIndex: 1 }, glass: { borderRadius: 30, overflow: 'hidden' },
  contacts: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 6, gap: 12 },
  contact: { alignItems: 'center', minWidth: 64, paddingHorizontal: 2 },
  contactStar: { position: 'absolute', top: -6, right: -6 },
  avatarHalo: { borderColor: 'rgba(72, 158, 118, 0.7)', shadowColor: '#3f9a6e', shadowOpacity: 0.5, shadowRadius: 9, shadowOffset: { width: 0, height: 0 } },
  circleOn: { borderWidth: 2, borderColor: ink },
  contactLabel: { marginTop: 4, color: ink, fontSize: 11, lineHeight: 14, textAlign: 'center' },
  plus: { width: 54, height: 54, borderRadius: 27, borderWidth: 1, borderColor: ink, alignItems: 'center', justifyContent: 'center' },
  plusMark: { color: ink, fontSize: 32, lineHeight: 34 },
});