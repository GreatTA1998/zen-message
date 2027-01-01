import { withExternalFlow } from './externalFlow.js';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';

export async function readExpoPushToken() {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
  if (!projectId) return null;
  const current = await Notifications.getPermissionsAsync();
  if (current.status !== 'granted' && (await withExternalFlow(() => Notifications.requestPermissionsAsync())).status !== 'granted') return null;
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data ?? null;
}

/** Fires when APNs/FCM rotates the device token (reinstall, restore, OS update). */
export function addPushTokenListener(listener) {
  try { return Notifications.addPushTokenListener(listener); } catch { return null; }
}
