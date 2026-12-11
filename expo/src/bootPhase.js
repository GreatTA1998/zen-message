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

/** One short SafeMode line from a Firestore/JS error (code · message). */
export function safeDetail(error) {
  if (!error) return '';
  const code = typeof error.code === 'string' ? error.code : '';
  const msg = String(error.message || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  return [code, msg].filter(Boolean).join(' · ');
}
