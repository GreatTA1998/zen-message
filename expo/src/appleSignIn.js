import * as AppleAuthentication from 'expo-apple-authentication';
import { Platform } from 'react-native';

export async function signInWithApple(onCredential) {
  try {
    if (Platform.OS !== 'ios') return { provider: 'apple', missing: 'apple_unavailable' };
    if (!(await AppleAuthentication.isAvailableAsync())) return { provider: 'apple', missing: 'apple_unavailable' };
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
    if (!credential?.user) return { provider: 'apple', error: 'apple_no_credential' };
    if (!credential.identityToken) {
      return { provider: 'apple', subject: credential.user, error: 'apple_no_identity_token' };
    }
    onCredential?.();
    return { provider: 'apple', subject: credential.user, idToken: credential.identityToken, firstName: credential.fullName?.givenName || '' };
  } catch (error) {
    if (error?.code === 'ERR_REQUEST_CANCELED') return { provider: 'apple', cancelled: true };
    return { provider: 'apple', error: typeof error?.code === 'string' ? error.code : 'apple_sign_in_failed' };
  }
}
