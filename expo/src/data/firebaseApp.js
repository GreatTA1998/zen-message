import { getApps, initializeApp } from 'firebase/app';
import { authDomain, firebaseConfig } from './config.js';
const APP = 'zen-auth';
export function firebaseApp() {
  const domain = authDomain();
  const existing = getApps().find((app) => app.name === APP);
  const app = existing ?? initializeApp({ ...firebaseConfig, authDomain: domain }, APP);
  return app.options.authDomain === domain ? app : null;
}
