import { getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { firstName } from './people.js';

export const FIREBASE_AUTH_HOST = 'project-z-e00fd.firebaseapp.com';
const APP_AUTH_HOSTS = new Set(['zen-messenger.vercel.app', 'zen-message.com', 'www.zen-message.com']);
const APP_NAME = 'zen-auth';

export const firebaseConfig = {
  apiKey: 'AIzaSyCMj9SsNMKDI9EezOzg_jowsYUOfaCbivc',
  projectId: 'project-z-e00fd',
  storageBucket: 'project-z-e00fd.appspot.com',
  messagingSenderId: '37588438028',
  appId: '1:37588438028:web:82c870a2fe6af985d67229',
};

export function resolveAuthDomain(hostname = '') {
  return APP_AUTH_HOSTS.has(hostname) ? hostname : FIREBASE_AUTH_HOST;
}

export function authDomain() {
  // RN/iOS often has `window` without `location`; bare `.hostname` throws and surfaces as google_sign_in_failed.
  const hostname = typeof window !== 'undefined' ? window.location?.hostname || '' : '';
  return resolveAuthDomain(hostname);
}

export function authHandlerUrl(domain = authDomain()) {
  return `https://${domain}/__/auth/handler`;
}

export function firebaseAuth() {
  const domain = authDomain();
  const existing = getApps().find((app) => app.name === APP_NAME);
  const app = existing ?? initializeApp({ ...firebaseConfig, authDomain: domain }, APP_NAME);
  if (app.options.authDomain !== domain) return null;
  return getAuth(app);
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

/** The host takes identity only from this Firebase ID token (src/lib/signInToken.js), never from the subject. */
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