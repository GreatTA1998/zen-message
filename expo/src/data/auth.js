import { onAuthStateChanged, signInWithCustomToken, signOut } from 'firebase/auth';
import { firebaseAuth } from './firebase';
import { hostPost } from './host.js';
import { isUid } from './schema.js';
import { saveLastProvider } from '../session.js';
import { event } from '../telemetry.js';

const noticeFor = (error) => {
  const code = error?.code || error?.error || error?.missing;
  if (code === 'sign_in_unverified') return 'Sign-in could not be verified. Try again.';
  if (code === 'code_exhausted') return 'Could not create an account right now.';
  if (code === 'identity_collision') {
    return 'This sign-in matches two existing Zen accounts. Sign in with your usual provider, then link the other in Account settings.';
  }
  if (code === 'provider_in_use') return 'That sign-in is already linked to a different Zen account.';
  if (code === 'host_timeout' || code === 'host_unreachable') {
    return `Could not reach Zen Message (${code}). Check your connection and try again.`;
  }
  if (typeof code === 'string' && code.length > 0 && code.length < 48) return `Could not finish sign-in (${code}).`;
  return 'Could not finish sign-in (unknown).';
};

/** Auth mint can cold-start past the default 4s hostPost budget (R24). */
export const AUTH_TOKEN_TIMEOUT_MS = 12_000;

/** Exchange a provider result `{idToken, firstName?}` for a Firebase custom-token session (uid = Zen ID). */
export async function signInWithProvider(result, { hostPostImpl = hostPost, auth = firebaseAuth(), track = event } = {}) {
  if (result?.cancelled) return { notice: '' };
  if (!result?.idToken) return { notice: noticeFor(result?.error ? result : { code: 'provider_no_token' }) };
  const t0 = Date.now();
  try {
    const { customToken } = await hostPostImpl(
      '/api/auth/token',
      { idToken: result.idToken, firstName: result.firstName || '' },
      undefined,
      { timeoutMs: AUTH_TOKEN_TIMEOUT_MS },
    );
    track('sign_in.token_mint', { ok: true, ms: Date.now() - t0 });
    if (!auth) {
      track('sign_in.custom_token', { ok: false, code: 'auth_unavailable' });
      return { notice: noticeFor({ code: 'auth_unavailable' }) };
    }
    if (!customToken) {
      track('sign_in.custom_token', { ok: false, code: 'custom_token_missing' });
      return { notice: noticeFor({ code: 'custom_token_missing' }) };
    }
    const t1 = Date.now();
    await signInWithCustomToken(auth, customToken);
    track('sign_in.custom_token', { ok: true, ms: Date.now() - t1 });
    if (result?.provider === 'apple' || result?.provider === 'google') await saveLastProvider(result.provider);
    return { notice: '' };
  } catch (error) {
    track('sign_in.token_mint', { ok: false, code: error?.code || 'sign_in_failed', ms: Date.now() - t0 });
    return { notice: noticeFor(error) };
  }
}

/** Attach another IdP while signed in. Provider UI may swap Auth; on failure we sign out rather than mint a new uid. */
export async function linkProvider(runProvider, { hostPostImpl = hostPost, auth = firebaseAuth() } = {}) {
  const user = auth?.currentUser;
  if (!user || !isUid(user.uid)) return 'Sign in first.';
  const zenUid = user.uid;
  let zenToken;
  try { zenToken = await user.getIdToken(); } catch { return 'Sign in first.'; }
  const dropIfSwapped = async () => { if (auth.currentUser?.uid !== zenUid) try { await signOut(auth); } catch { /* signed out */ } };
  let result;
  try { result = await runProvider(); } catch (error) { await dropIfSwapped(); return noticeFor(error); }
  if (result?.cancelled || !result?.idToken) {
    await dropIfSwapped();
    return result?.cancelled ? '' : noticeFor(result?.error ? result : { code: 'provider_no_token' });
  }
  try {
    await hostPostImpl('/api/auth/link', { idToken: result.idToken }, zenToken, { timeoutMs: AUTH_TOKEN_TIMEOUT_MS });
    if (auth.currentUser?.uid !== zenUid) {
      const outcome = await signInWithProvider(result, { hostPostImpl, auth });
      if (outcome?.notice) { await dropIfSwapped(); return outcome.notice; }
    }
    if (result.provider === 'apple' || result.provider === 'google') await saveLastProvider(result.provider);
    return '';
  } catch (error) {
    await dropIfSwapped();
    return noticeFor(error);
  }
}

export async function signOutUser({ auth = firebaseAuth() } = {}) {
  if (auth?.currentUser) await signOut(auth);
}

export const DELETE_TIMEOUT_MS = 20_000;
/** Loaded on demand: expo-apple-authentication is native-only. */
const appleCodeNow = async () => (await import('../appleSignIn.js')).appleAuthorizationCode();

/**
 * Host deletes Firestore + Auth; returns '' on success or a short message.
 * An Apple account makes the host answer `apple_reauth_required`; we then ask Apple for a fresh authorization code
 * (so the host can revoke Apple's tokens, guideline 5.1.1(v)) and retry. Nothing is deleted until that succeeds.
 */
export async function deleteAccount({ hostPostImpl = hostPost, auth = firebaseAuth(), reauthApple = appleCodeNow } = {}) {
  const user = auth?.currentUser;
  if (!user) return '';
  try {
    const idToken = await user.getIdToken();
    let body = {};
    for (let attempt = 0; ; attempt += 1) {
      try {
        await hostPostImpl('/api/account/delete', body, idToken, { timeoutMs: DELETE_TIMEOUT_MS });
        break;
      } catch (error) {
        if (error?.code !== 'apple_reauth_required' || attempt >= 2) throw error;
        const apple = await reauthApple();
        if (apple.cancelled) return 'Confirm with Apple to delete this account. Nothing was deleted.';
        if (apple.error) return `Could not confirm with Apple (${apple.error}). Nothing was deleted.`;
        body = apple.code ? { appleCode: apple.code } : { appleUnavailable: true };
      }
    }
    await signOut(auth);
    return '';
  } catch (error) {
    const code = error?.code || error?.message;
    if (code === 'apple_account_mismatch') return 'Use the Apple ID you signed in with. Nothing was deleted.';
    return typeof code === 'string' && code.length < 64 ? `Could not delete account (${code}).` : 'Could not delete account.';
  }
}

/** Silently swap a leftover Google/Apple Firebase user (uid ≠ Zen ID) for a custom-token session. */
export async function exchangeFirebaseUser(user, { hostPostImpl = hostPost, auth = firebaseAuth() } = {}) {
  if (!user || user.isAnonymous || isUid(user.uid) || !auth) return user;
  const idToken = await user.getIdToken();
  const { customToken } = await hostPostImpl('/api/auth/token', {
    idToken,
    firstName: user.displayName?.split(/\s+/)[0] || '',
  });
  await signInWithCustomToken(auth, customToken);
  return auth.currentUser;
}

export { onAuthStateChanged, noticeFor };
