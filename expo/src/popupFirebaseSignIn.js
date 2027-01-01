import { signInWithPopup } from 'firebase/auth';
import { firebaseAuth, signedInSubject } from './firebaseAuth.js';

const POPUP_CANCEL = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);

/** Web sign-in through Firebase's popup. Only a missing Firebase app is "unavailable"; any other failure keeps its Firebase code. */
export async function popupFirebaseSignIn(provider, createProvider, onCredential, session) {
  const auth = session === undefined ? firebaseAuth() : session;
  if (!auth) return { provider, missing: `${provider}_unavailable` };
  try {
    const credential = await signInWithPopup(auth, createProvider());
    onCredential?.();
    return (await signedInSubject(credential?.user)) || { provider, error: `${provider}_no_subject` };
  } catch (error) {
    return POPUP_CANCEL.has(error?.code) ? { provider, cancelled: true } : { provider, error: error?.code || 'popup_sign_in_failed' };
  }
}
