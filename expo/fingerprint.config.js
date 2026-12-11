/** @type {import('expo/fingerprint').Config} */
// Balanced stays the default. android/ios scripts can change the native binary;
// the rest (unit tests, OTA gates) must not.
module.exports = {
  fileHookTransform(source, chunk, isEndOfFile) {
    if (source.type !== 'contents' || source.id !== 'packageJson:scripts' || !isEndOfFile) return chunk;
    const scripts = JSON.parse(String(chunk));
    const native = {};
    if (scripts.android) native.android = scripts.android;
    if (scripts.ios) native.ios = scripts.ios;
    return JSON.stringify(native);
  },
};
