/** BootPhase: loading | signedOut | safe | ready — ChatScreen mounts only in ready. */
export function resolveBootPhase({ booted, token, inboxSettled, crashed }) {
  if (crashed) return 'safe';
  if (!booted) return 'loading';
  if (!token) return 'signedOut';
  if (!inboxSettled) return 'loading';
  return 'ready';
}

/** ErrorBoundary → SafeMode: any render/lifecycle throw becomes BootPhase safe. */
export function boundaryStateFromError(error) {
  return { error };
}
