import { OAuthProvider } from 'firebase/auth';
import { popupFirebaseSignIn } from './popupFirebaseSignIn.js';

export const signInWithApple = (onCredential, session) => popupFirebaseSignIn('apple', () => {
  const provider = new OAuthProvider('apple.com');
  provider.addScope('email');
  provider.addScope('name');
  return provider;
}, onCredential, session);

/** The web popup never exposes the authorization code, so web deletes skip the Apple revocation step. */
export const appleAuthorizationCode = async () => ({ unavailable: true });
