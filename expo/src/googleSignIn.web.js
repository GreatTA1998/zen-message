import { GoogleAuthProvider } from 'firebase/auth';
import { popupFirebaseSignIn } from './popupFirebaseSignIn.js';

export const signInWithGoogle = (onCredential) => popupFirebaseSignIn('google', () => new GoogleAuthProvider(), onCredential);
