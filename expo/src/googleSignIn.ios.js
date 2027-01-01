import { withExternalFlow } from './externalFlow.js';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { GoogleAuthProvider as LinkGoogleAuthProvider, signInWithCredential as signInLinkCredential } from 'firebase/auth';
import { GoogleAuthProvider, signInWithCredential } from './data/firebase';
import { firebaseAuth, googleSubjectFromUser, signedInSubject } from './firebaseAuth.js';
import { GOOGLE_IOS_CLIENT_ID, GOOGLE_WEB_CLIENT_ID, googleErrorCode } from './googleOAuth.js';

let configured = false;

function ensureConfigured() {
  if (configured) return;
  GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, iosClientId: GOOGLE_IOS_CLIENT_ID, offlineAccess: false });
  configured = true;
}

export async function signInWithGoogle(onCredential, session) {
  // The user-facing "Google sign-in is not available right now." string is ONLY for missing: google_unavailable.
  // On iOS that must mean a real prerequisite failure — never a swallowed SDK/Firebase error (that was the #109 bug).
  if (!GOOGLE_IOS_CLIENT_ID) return { provider: 'google', missing: 'google_unavailable' };
  try {
    const auth = session === undefined ? firebaseAuth() : session;
    if (!auth) return { provider: 'google', error: 'firebase_auth_unavailable' };
    ensureConfigured();
    const result = await withExternalFlow(() => GoogleSignin.signIn());
    // v17 resolves cancel as { type: 'cancelled' } instead of throwing.
    if (result?.type === 'cancelled') return { provider: 'google', cancelled: true };
    const idToken = result?.data?.idToken || result?.idToken;
    if (!idToken) return { provider: 'google', error: 'google_no_id_token' };
    onCredential?.();
    const signed = session === undefined ? await signInWithCredential(auth, GoogleAuthProvider.credential(idToken)) : await signInLinkCredential(auth, LinkGoogleAuthProvider.credential(idToken));
    const subject = await signedInSubject(signed?.user, googleSubjectFromUser);
    if (!subject) return { provider: 'google', error: 'google_no_subject' };
    return subject;
  } catch (error) {
    const code = googleErrorCode(error);
    if (code === 'cancelled') return { provider: 'google', cancelled: true };
    return { provider: 'google', error: code };
  }
}
