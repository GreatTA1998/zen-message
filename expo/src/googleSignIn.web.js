import { GoogleAuthProvider } from 'firebase/auth';
import { popupFirebaseSignIn } from './popupFirebaseSignIn.js';

export const signInWithGoogle = (onCredential, session) => popupFirebaseSignIn('google', () => new GoogleAuthProvider(), onCredential, session);
