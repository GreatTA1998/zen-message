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
  const auth = firebaseAuth();
  if (!auth || !GOOGLE_IOS_CLIENT_ID) return { provider: 'google', missing: 'google_unavailable' };
  try {
    ensureConfigured();
    const result = await GoogleSignin.signIn();
    const idToken = result?.data?.idToken || result?.idToken;
    if (!idToken) return { provider: 'google', missing: 'google_unavailable' };
    const subject = googleSubjectFromUser((await signInWithCredential(auth, GoogleAuthProvider.credential(idToken)))?.user);
    if (!subject) return { provider: 'google', missing: 'google_unavailable' };
    return subject;
  } catch (error) {
    const code = error?.code;
    if (code === 'SIGN_IN_CANCELLED' || code === '-5') return { provider: 'google', cancelled: true };
    return { provider: 'google', missing: 'google_unavailable', reason: typeof code === 'string' ? code : 'google_sign_in_failed' };
  }
}
