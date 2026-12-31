/**
 * Native iOS/Android use @react-native-firebase/firestore (native gRPC with automatic foreground and
 * network reconnect). The web JS long-poll disableNetwork/enableNetwork workaround is a no-op here.
 */
export const RECONNECT_THROTTLE_MS = 2000;
export const reconnectFirestore = () => Promise.resolve(false);
export const isForegroundReturn = (prev, next) => next === 'active' && (prev === 'background' || prev === 'inactive');
export const watchForegroundReconnect = () => () => {};
export const watchNotificationOpenReconnect = () => () => {};
