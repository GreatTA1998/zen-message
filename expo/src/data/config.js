export const FIREBASE_AUTH_HOST = 'project-z-e00fd.firebaseapp.com';
const APP_AUTH_HOSTS = new Set(['zen-messenger.vercel.app', 'zen-message.com', 'www.zen-message.com']);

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
  const hostname = typeof window !== 'undefined' ? window.location?.hostname || '' : '';
  return resolveAuthDomain(hostname);
}

export function authHandlerUrl(domain = authDomain()) {
  return `https://${domain}/__/auth/handler`;
}
