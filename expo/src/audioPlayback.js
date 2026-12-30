let active = null;

/** Ensure only one audio bubble plays at a time: pauses the previous player before claiming playback. */
export function claimAudioPlayback(id, pause) {
  if (active && active.id !== id) {
    const prev = active;
    active = null;
    try { prev.pause?.(); } catch { /* ignore */ }
  }
  active = { id, pause };
}

export function releaseAudioPlayback(id) {
  if (active && active.id === id) active = null;
}

export function activeAudioPlaybackId() {
  return active?.id ?? null;
}

/** Format seconds as m:ss or h:mm:ss; returns '' for missing/invalid durations. */
export function formatAudioDuration(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return '';
  const total = Math.round(n);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}
