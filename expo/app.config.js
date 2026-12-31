const app = require('./app.json');
const { GOOGLE_IOS_CLIENT_ID, assertGoogleIosClientId, googleIosUrlScheme } = require('./src/googleOAuth.js');

assertGoogleIosClientId(GOOGLE_IOS_CLIENT_ID);

function withGoogleIosPlugin(plugins) {
  const scheme = googleIosUrlScheme(GOOGLE_IOS_CLIENT_ID);
  if (!scheme) return plugins;
  return plugins.map((plugin) => {
    if (plugin === '@react-native-google-signin/google-signin') {
      return [plugin, { iosUrlScheme: scheme }];
    }
    if (Array.isArray(plugin) && plugin[0] === '@react-native-google-signin/google-signin') {
      return [plugin[0], { ...(plugin[1] || {}), iosUrlScheme: scheme }];
    }
    return plugin;
  });
}

module.exports = () => {
  // Fingerprint runtime (#161): do not bake EXPO_WEB_BASE into config (JS-only).
  const expo = { ...app.expo };
  const plugins = withGoogleIosPlugin(expo.plugins || []);
  const hasBuildProps = plugins.some((p) => p === 'expo-build-properties' || (Array.isArray(p) && p[0] === 'expo-build-properties'));
  if (!hasBuildProps) {
    plugins.push([
      'expo-build-properties',
      {
        ios: {
          deploymentTarget: '16.4',
          // TF15–17: precompiled ExpoImageManipulator ABI ≠ ExpoModulesCore. Source-build for all profiles.
          usePrecompiledModules: false,
          // Keep static + modular_headers: Google Sign-In already depends on this.
          // RNFirebase pinned to 23.x (CocoaPods) so we avoid SPM/dynamic which breaks that path.
          useFrameworks: 'static',
          forceStaticLinking: ['RNFBApp', 'RNFBAuth', 'RNFBCrashlytics', 'RNFBFirestore'],
          extraPods: [
            { name: 'AppCheckCore', modular_headers: true },
            { name: 'GoogleUtilities', modular_headers: true },
            { name: 'GoogleUtilities/Environment', modular_headers: true },
            { name: 'GoogleUtilities/UserDefaults', modular_headers: true },
            { name: 'RecaptchaInterop', modular_headers: true },
          ],
        },
      },
    ]);
  }
  expo.plugins = plugins;
  // Bake iOS Google client into the manifest — EAS non-EXPO_PUBLIC_ vars are not inlined into JS.
  expo.extra = {
    ...(expo.extra || {}),
    googleIosClientId: GOOGLE_IOS_CLIENT_ID,
    ...(String(process.env.OTA_TITLE || '').trim() ? { updateTitle: String(process.env.OTA_TITLE).trim() } : {}),
  };
  expo.ios = {
    ...(expo.ios || {}),
    usesAppleSignIn: true,
    entitlements: { ...(expo.ios?.entitlements || {}), 'com.apple.developer.applesignin': ['Default'] },
  };
  return expo;
};
