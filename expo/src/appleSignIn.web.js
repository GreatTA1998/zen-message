import { OAuthProvider } from 'firebase/auth';
import { popupFirebaseSignIn } from './popupFirebaseSignIn.js';

export const signInWithApple = (onCredential) => popupFirebaseSignIn('apple', () => {
  const provider = new OAuthProvider('apple.com');
  provider.addScope('email');
  provider.addScope('name');
  return provider;
}, onCredential);
