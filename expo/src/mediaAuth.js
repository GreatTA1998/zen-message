import { signInAnonymously } from 'firebase/auth';
import { firebaseAuth } from './firebaseAuth.js';

/**
 * Firebase identity for Storage uploads/reads. Uses the signed-in Firebase user (Google/Apple on web, Google on iOS)
 * and otherwise an anonymous Firebase user (Apple on iOS never signs into Firebase). Requires the Anonymous
 * provider to be enabled in Firebase Auth. Returns null when unavailable → the app falls back to inline media.
 */
let pending = null;
export async function mediaAuth() {
  const auth = firebaseAuth();
  if (!auth) return null;
  try {
    if (auth.authStateReady) await auth.authStateReady();
    let user = auth.currentUser;
    if (!user) { pending ??= signInAnonymously(auth).finally(() => { pending = null; }); user = (await pending)?.user; }
    return user ? { uid: user.uid, token: await user.getIdToken() } : null;
  } catch {
    return null;
  }
}
