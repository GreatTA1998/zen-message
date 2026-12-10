const SESSION_PROVIDERS = new Set(['apple', 'google']);
const timedOut = (error) => error?.code === 'firestore_timeout' || error?.code === 'host_timeout';
const signInFail = (notice = 'Could not finish sign-in.') => ({ screen: 'login', notice, token: null, user: null });
const noticeFor = (error) => {
  const code = error?.code || error?.message;
  if (timedOut(error)) return 'Sign-in timed out. Check your connection and try again.';
  if (code === 'session_not_saved') return 'Could not save sign-in on this device.';
  if (code === 'provider_subject_missing') return 'Sign-in could not be completed on this device.';
  return typeof code === 'string' && code.length > 0 && code.length < 48 ? `Could not finish sign-in (${code}).` : 'Could not finish sign-in.';
};

export const acceptAppleCredential = (credential, deps) => finishSignIn('apple', credential, deps);

export async function finishSignIn(provider, credential, { request, saveSession, loadSession, refresh }) {
  if (!credential?.user) return signInFail('Sign-in could not be completed on this device.');
  if (!SESSION_PROVIDERS.has(provider)) return signInFail();
  const body = { provider, subject: credential.user, idToken: credential.idToken || '', firstName: credential.firstName || '', email: credential.email || '' };
  try {
    let session;
    try { session = await request('/v1/session', { method: 'POST', body }); }
    catch (error) {
      if (!timedOut(error)) throw error;
      session = await request('/v1/session', { method: 'POST', body });
    }
    if (!session?.token) throw Object.assign(new Error('session_missing'), { code: 'session_missing' });
    await saveSession(session.token);
    if ((await loadSession()) !== session.token) throw Object.assign(new Error('session_not_saved'), { code: 'session_not_saved' });
    await refresh(session);
    return { screen: session.user?.onboarded ? 'main' : 'onboarding', notice: '', token: session.token, user: session.user };
  } catch (error) {
    await saveSession(null).catch(() => {});
    return signInFail(noticeFor(error));
  }
}
