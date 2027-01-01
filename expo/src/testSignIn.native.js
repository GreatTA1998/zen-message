/**
 * Test-only sign-in for emulator/simulator smoke runs (React Native Firebase modular API).
 * App.js calls this only when __DEV__ is true, and only when the debug app's private storage holds a
 * harness record with the test credentials.
 */
import * as RnfbAuth from '@react-native-firebase/auth';

export async function testSignIn(auth, email, password) {
  await RnfbAuth.signInWithEmailAndPassword(auth, email, password);
}
