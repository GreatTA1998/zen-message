import { withExternalFlow } from './externalFlow.js';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { GoogleAuthProvider as LinkGoogleAuthProvider, signInWithCredential as signInLinkCredential } from 'firebase/auth';
import { GoogleAuthProvider, signInWithCredential } from './data/firebase';
import { firebaseAuth, googleSubjectFromUser, signedInSubject } from './firebaseAuth.js';
import { GOOGLE_WEB_CLIENT_ID, googleErrorCode } from './googleOAuth.js';

let configured = false;

function ensureConfigured() {
  if (configured) return;
  // webClientId makes Google return an ID token whose audience is the Firebase web client, so Firebase accepts it.
  // Android identifies the app by package name + signing SHA-1 registered in Firebase (no Android client id in JS).
  GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, offlineAccess: false });
  configured = true;
}

export async function signInWithGoogle(onCredential, session) {
  // Same contract as iOS: missing: google_unavailable only for a real missing prerequisite; SDK/Firebase failures
  // surface their own code as result.error so they are never hidden behind "not available right now".
  if (!GOOGLE_WEB_CLIENT_ID) return { provider: 'google', missing: 'google_unavailable' };
  try {
    const auth = session === undefined ? firebaseAuth() : session;
    if (!auth) return { provider: 'google', error: 'firebase_auth_unavailable' };
    await withExternalFlow(() => GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true }));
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
