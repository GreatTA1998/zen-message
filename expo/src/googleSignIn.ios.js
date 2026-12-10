import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { firebaseAuth, googleSubjectFromUser } from './firebaseAuth.js';
import { GOOGLE_IOS_CLIENT_ID, GOOGLE_WEB_CLIENT_ID } from './googleOAuth.js';

let configured = false;

function ensureConfigured() {
  if (configured) return;
  GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, iosClientId: GOOGLE_IOS_CLIENT_ID, offlineAccess: false });
  configured = true;
}

export const completeGoogleRedirect = async () => null;

export async function signInWithGoogle() {
  // The user-facing "Google sign-in is not available right now." string is ONLY for missing: google_unavailable.
  // On iOS that must mean a real prerequisite failure — never a swallowed SDK/Firebase error (that was the #109 bug).
  if (!GOOGLE_IOS_CLIENT_ID) return { provider: 'google', missing: 'google_unavailable' };
  const auth = firebaseAuth();
  if (!auth) return { provider: 'google', error: 'firebase_auth_unavailable' };
  try {
    ensureConfigured();
    const result = await GoogleSignin.signIn();
    const idToken = result?.data?.idToken || result?.idToken;
    if (!idToken) return { provider: 'google', error: 'google_no_id_token' };
    const subject = googleSubjectFromUser((await signInWithCredential(auth, GoogleAuthProvider.credential(idToken)))?.user);
    if (!subject) return { provider: 'google', error: 'google_no_subject' };
    return subject;
  } catch (error) {
    const code = error?.code;
    if (code === 'SIGN_IN_CANCELLED' || code === '-5') return { provider: 'google', cancelled: true };
    return { provider: 'google', error: typeof code === 'string' && code ? code : 'google_sign_in_failed' };
  }
}
