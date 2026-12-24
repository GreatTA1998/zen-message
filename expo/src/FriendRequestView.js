import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme, tap } from './chatTheme';
import { PersonAvatar } from './contacts';

export function FriendRequestView({ contact, onAccept, onDecline, onBlock, onReport, busy }) {
  const { styles } = useTheme(makeStyles);
  return (
    <View style={styles.screen}>
      <View style={styles.card}>
        <PersonAvatar id={contact.id} name={contact.firstName} uri={contact.avatar} size={88} />
        <Text style={styles.name}>{contact.firstName || contact.id}</Text>
        <Text style={styles.id}>{contact.id}</Text>
        <Text style={styles.lead}>wants to be your contact</Text>
      </View>
      <View style={styles.actions}>
        <Pressable testID="friend-decline" accessibilityRole="button" accessibilityLabel="Decline" disabled={busy} onPress={onDecline} style={tap(styles.button, styles.decline)}>
          <Text style={styles.declineText}>Decline</Text>
        </Pressable>
        <Pressable testID="friend-accept" accessibilityRole="button" accessibilityLabel="Accept" disabled={busy} onPress={onAccept} style={tap(styles.button, styles.accept)}>
          <Text style={styles.acceptText}>Accept</Text>
        </Pressable>
      </View>
      <View style={styles.more}>
        <Pressable testID="friend-block" accessibilityRole="button" accessibilityLabel="Block" disabled={busy} onPress={onBlock} style={tap(styles.link)}><Text style={styles.linkText}>Block</Text></Pressable>
        <Pressable testID="friend-report" accessibilityRole="button" accessibilityLabel="Report" disabled={busy} onPress={onReport} style={tap(styles.link)}><Text style={styles.linkText}>Report</Text></Pressable>
      </View>
    </View>
  );
}

const makeStyles = ({ ink, paper, alert }) => StyleSheet.create({
  screen: { flex: 1, width: '100%', backgroundColor: paper, paddingHorizontal: 20, paddingTop: 28, gap: 24, alignItems: 'center' },
  card: { alignItems: 'center', gap: 8 },
  name: { color: ink, fontSize: 22, lineHeight: 28, fontWeight: '600' },
  id: { color: ink, fontSize: 16, lineHeight: 20, letterSpacing: 2 },
  lead: { color: ink, fontSize: 17, lineHeight: 22, marginTop: 4 },
  actions: { width: '100%', maxWidth: 360, flexDirection: 'row', gap: 12 },
  button: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: ink, alignItems: 'center', justifyContent: 'center' },
  decline: { backgroundColor: paper },
  accept: { backgroundColor: ink },
  more: { flexDirection: 'row', gap: 32 }, link: { paddingVertical: 8, paddingHorizontal: 12 }, linkText: { color: alert, fontSize: 16, lineHeight: 21 },
  declineText: { color: ink, fontSize: 17 },
  acceptText: { color: paper, fontSize: 17 },
});