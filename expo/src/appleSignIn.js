import { withExternalFlow } from './externalFlow.js';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Platform } from 'react-native';

export async function signInWithApple(onCredential) {
  try {
    if (Platform.OS !== 'ios') return { provider: 'apple', missing: 'apple_unavailable' };
    if (!(await AppleAuthentication.isAvailableAsync())) return { provider: 'apple', missing: 'apple_unavailable' };
    const credential = await withExternalFlow(() => AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
    }));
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

/** Fresh authorization code for revoking Apple's tokens at account deletion (re-prompts the user to confirm with Apple). */
export async function appleAuthorizationCode() {
  try {
    if (Platform.OS !== 'ios' || !(await AppleAuthentication.isAvailableAsync())) return { unavailable: true };
    const credential = await withExternalFlow(() => AppleAuthentication.signInAsync({ requestedScopes: [] }));
    return credential?.authorizationCode ? { code: credential.authorizationCode } : { error: 'apple_no_code' };
  } catch (error) {
    if (error?.code === 'ERR_REQUEST_CANCELED') return { cancelled: true };
    return { error: typeof error?.code === 'string' ? error.code : 'apple_sign_in_failed' };
  }
}
