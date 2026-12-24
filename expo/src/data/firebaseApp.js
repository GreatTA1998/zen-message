import { getApps, initializeApp } from 'firebase/app';
import { firebaseConfig } from './config.js';

const APP = 'zen-auth';
export const firebaseApp = () => getApps().find((app) => app.name === APP) ?? initializeApp(firebaseConfig, APP);
