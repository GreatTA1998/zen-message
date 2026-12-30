import { resolveAudioType } from './mediaRef.js';

export const AUDIO_MAX_BYTES = 25 * 1024 * 1024;
export const AUDIO_PICKER_TYPES = ['audio/*'];

/** Clean filename for display and storage (1..160 chars, no control chars or path separators). */
export function sanitizeAudioFileName(rawName, ext = 'm4a') {
  const base = String(rawName || '')
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  const safe = base || `audio.${ext}`;
  return safe.slice(0, 160);
}

/** Validate a local audio file candidate (from document picker or share sheet). */
export function validateAudioFile(input) {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Unsupported audio format.' };
  const uri = typeof input.uri === 'string' && input.uri.trim() ? input.uri.trim() : '';
  const hasWebFile = Boolean(input.file && typeof input.file === 'object');
  if (!uri && !hasWebFile) return { ok: false, error: 'Audio file is unavailable.' };
  const resolved = resolveAudioType(input.mime || input.mimeType, input.name || input.fileName || uri);
  if (!resolved) return { ok: false, error: 'Unsupported audio format. Use m4a, aac, mp3, wav, caf, ogg, or flac.' };
  const size = Number(input.size ?? input.fileSize);
  if (Number.isFinite(size) && size > 0 && size >= AUDIO_MAX_BYTES) {
    return { ok: false, error: 'Audio files must be under 25 MB.' };
  }
  const duration = Number(input.duration);
  const name = sanitizeAudioFileName(input.name || input.fileName, resolved.ext);
  return {
    ok: true,
    file: {
      ...(uri ? { uri } : {}),
      ...(hasWebFile ? { file: input.file } : {}),
      name,
      mime: resolved.mime,
      ...(Number.isInteger(size) && size > 0 ? { size } : {}),
      ...(Number.isFinite(duration) && duration > 0 && duration <= 86400 ? { duration: Math.round(duration * 100) / 100 } : {}),
    },
  };
}

/** Fallback text stored in `body` when an audio file is sent with no caption, so older clients show a clean label instead of an empty message. */
export function audioFallbackBody(file) {
  const name = typeof file?.name === 'string' && file.name.trim() ? file.name.trim() : 'Audio file';
  return `Audio: ${name}`;
}

/** True when `body` is purely the auto-generated old-client fallback for `file`, so new clients don't render a duplicate text bubble. */
export function isAudioFallbackBody(body, file) {
  if (!file || typeof body !== 'string') return false;
  return body.trim() === audioFallbackBody(file);
}
