import { signInAnonymously } from 'firebase/auth';
import { firebaseAuth } from './firebaseAuth.js';

/**
 * Firebase identity for Storage. Prefers the signed-in user (custom-token Zen ID); falls back to anonymous
 * when nobody is signed in. Returns null when unavailable → the app falls back to inline media.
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
