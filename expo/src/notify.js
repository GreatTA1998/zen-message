import { withExternalFlow } from './externalFlow.js';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

const DIGEST_ID = 'zen-digest';

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const quiet = notification?.request?.content?.data?.quiet === true;
    return { shouldPlaySound: !quiet, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true };
  },
});

export async function prepareNotifications() {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('zen-normal', { name: 'Messages', importance: Notifications.AndroidImportance.HIGH, sound: 'default' });
      // Channel sounds are fixed once Android creates a channel, so the chirp lives on a new 'zen-chirp' channel.
      await Notifications.setNotificationChannelAsync('zen-chirp', { name: 'Messages', importance: Notifications.AndroidImportance.HIGH, sound: 'zen_chirp.wav' });
      await Notifications.setNotificationChannelAsync('zen-quiet', { name: 'Quiet messages', importance: Notifications.AndroidImportance.LOW, sound: null, enableVibrate: false });
    }
    if ((await Notifications.getPermissionsAsync()).status !== 'granted') await withExternalFlow(() => Notifications.requestPermissionsAsync());
  } catch { /* web / simulators */ }
}

/** Drop any local digest armed by a pre-P6 build. The server pushes the summary now. */
export async function cancelArmedDigest() {
  if (Platform.OS === 'web') return;
  try { await Notifications.cancelScheduledNotificationAsync(DIGEST_ID); } catch {}
}

/** App icon badge = unread messages across chats; 0 on sign-out. */
export async function setBadge(n) {
  if (Platform.OS === 'web') return;
  try { await Notifications.setBadgeCountAsync(n); } catch { /* simulators / denied */ }
}
