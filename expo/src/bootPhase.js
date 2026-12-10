/** BootPhase: loading | signedOut | safe | ready — ChatScreen mounts only in ready. */
export function resolveBootPhase({ booted, uid, inboxReady, crashed }) {
  if (crashed) return 'safe';
  if (!booted) return 'loading';
  if (!uid) return 'signedOut';
  if (!inboxReady) return 'loading';
  return 'ready';
}

/** ErrorBoundary → SafeMode: any render/lifecycle throw becomes BootPhase safe. */
export function boundaryStateFromError(error) {
  return { error };
}
