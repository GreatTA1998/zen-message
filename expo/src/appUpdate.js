/**
 * OTA apply + a one-time "App updated." notice.
 *
 * The native config is checkAutomatically: ON_LOAD and fallbackToCacheTimeout: 0, so a published
 * update is only launched on the next cold start unless JS calls reloadAsync after fetchUpdateAsync.
 * This module fetches a ready update and reloads so the user does not have to force-quit twice.
 */
export const UPDATE_NOTICE = 'App updated.';
export const UPDATE_NOTICE_MS = 2800;
export const APPLIED_UPDATE_KEY = 'zen-message.applied-update';

/** Show the snackbar once for a downloaded OTA, never for the binary's embedded launch. */
export function noticeForLaunch({ updateId, isEmbeddedLaunch, lastShownId }) {
  if (!updateId || isEmbeddedLaunch || updateId === lastShownId) return null;
  return UPDATE_NOTICE;
}

/** Download a newer update if there is one and reload into it. No-ops when Updates is disabled (web, dev). */
export async function applyReadyUpdate(client) {
  if (!client?.isEnabled) return false;
  const check = await client.checkForUpdateAsync();
  if (!check?.isAvailable) return false;
  const fetched = await client.fetchUpdateAsync();
  if (!fetched?.isNew) return false;
  await client.reloadAsync();
  return true;
}
