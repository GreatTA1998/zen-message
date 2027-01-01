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

/** First stack frame of a JS error ("at ChatScreen (main.jsbundle:…)"), so a report names the failing function. */
export function stackTop(error) {
  const lines = String(error?.stack || '').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('at '));
  const frame = lines.find((l) => !/node_modules|react-native\/Libraries/.test(l)) || lines[0] || '';
  return frame.replace(/\(?[^\s()]*\/([^\s/()]+)(?=:\d+:\d+\)?$)/, '$1').slice(0, 120);
}

/** One short SafeMode line from a Firestore/JS error (code · message), plus the top stack frame when there is one. */
export function safeDetail(error) {
  if (!error) return '';
  const code = typeof error.code === 'string' ? error.code : '';
  const msg = String(error.message || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const head = [code, msg].filter(Boolean).join(' · ');
  const top = stackTop(error);
  return top ? [head, top].filter(Boolean).join('\n') : head;
}
