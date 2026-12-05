/**
 * One-time "App updated." notice. Applying updates is left to native expo-updates (ON_LOAD):
 * calling reloadAsync at launch crashed iOS (New Architecture teardown race, expo/expo#47315).
 */
export const UPDATE_NOTICE = 'App updated.';
export const UPDATE_NOTICE_MS = 5000;
export const APPLIED_UPDATE_KEY = 'zen-message.applied-update';

/** Show the snackbar once for a downloaded OTA, never for the binary's embedded launch. */
export function noticeForLaunch({ updateId, isEmbeddedLaunch, lastShownId }) {
  if (!updateId || isEmbeddedLaunch || updateId === lastShownId) return null;
  return UPDATE_NOTICE;
}

export const swipeDismisses = (dy) => dy >= 48;
/** Bottom offset above composer + keyboard (SafeAreaView already applied). */
export const snackbarBottom = (keyboardInset = 0) => 96 + Math.max(0, keyboardInset);
