/** @type {import('expo/fingerprint').Config} */
// Native scripts only, and OTA titles stay off the runtime hash. Manifest still carries the title.
module.exports = { fileHookTransform(source, chunk, end) {
  if (source.type !== 'contents' || !end) return chunk;
  if (source.id === 'packageJson:scripts') {
    const s = JSON.parse(chunk);
    return JSON.stringify({ ...(s.android && { android: s.android }), ...(s.ios && { ios: s.ios }) });
  }
  return source.id === 'expoConfig' ? String(chunk).replace(/,"updateTitle":"(?:\\.|[^"\\])*"/, '') : chunk;
} };
