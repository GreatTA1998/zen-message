// Sign-in screen phases. idle -> awaiting (provider sheet/browser open: buttons disabled, no "Signing in…")
// -> signing (provider returned a credential; Firebase/backend exchange running: "Signing in…") -> idle.
export const nextSignInPhase = (phase, event) =>
  event === 'press' ? (phase === 'idle' ? 'awaiting' : phase)
    : event === 'credential' ? (phase === 'awaiting' ? 'signing' : phase)
      : event === 'settled' ? 'idle' : phase;
