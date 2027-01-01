/**
 * Test-only sign-in for emulator/simulator smoke runs. App.js calls this only when __DEV__ is true,
 * and only when the debug app's private storage holds a harness record with the test credentials.
 */
import * as FirebaseAuth from 'firebase/auth';

export async function testSignIn(auth, email, password) {
  await FirebaseAuth.signInWithEmailAndPassword(auth, email, password);
}
