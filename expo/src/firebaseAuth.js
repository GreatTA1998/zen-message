import { firebaseAuth as dataAuth } from './data/firebase.js';
import { FIREBASE_AUTH_HOST, authDomain, authHandlerUrl, firebaseConfig, resolveAuthDomain } from './data/config.js';
import { firstName } from './people.js';

export { FIREBASE_AUTH_HOST, authDomain, authHandlerUrl, firebaseConfig, resolveAuthDomain };

export function firebaseAuth() {
  return dataAuth();
}

function withEmail(subject, user) {
  const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
  return email ? { ...subject, email } : subject;
}

export function appleSubjectFromUser(user) {
  if (!user) return null;
  const linked = user.providerData?.find((entry) => entry.providerId === 'apple.com');
  const subject = linked?.uid;
  if (!subject || subject.length < 4) return null;
  return withEmail({ provider: 'apple', subject, firstName: firstName(linked?.displayName || user.displayName) }, user);
}

export function googleSubjectFromUser(user) {
  // Anonymous Firebase users only exist to read/write media in Storage; they are never an app account.
  if (!user?.uid || user.isAnonymous) return null;
  return withEmail({ provider: 'google', subject: user.uid, firstName: firstName(user.displayName) }, user);
}

export function sessionSubjectFromUser(user) {
  return appleSubjectFromUser(user) || googleSubjectFromUser(user);
}

/** Host takes identity only from this Firebase ID token (src/lib/signInToken.js), never from the subject. */
export async function signedInSubject(user, subjectOf = sessionSubjectFromUser) {
  const subject = subjectOf(user);
  return subject ? { ...subject, idToken: await user.getIdToken() } : null;
}

export async function restoreAuthSubject() {
  const auth = firebaseAuth();
  if (!auth?.authStateReady) return null;
  try {
    await auth.authStateReady();
    return await signedInSubject(auth.currentUser);
  } catch {
    return null;
  }
}
