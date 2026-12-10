import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { api, inboxPath, isAuthFailure, setAuthSignOut } from './src/api';
import { LoginView } from './src/LoginView';
import { OnboardingView } from './src/OnboardingView';
import { listenForDigest, prepareNotifications, runNotificationEffects } from './src/notify';
import { paper } from './src/chatTheme';
import { ErrorBoundary, resolveBootPhase } from './src/boot';
import { ChatScreen } from './src/ChatScreen';
import { setCrashUserId } from './src/crashlytics';
import { isLookupCode, normalizeCode } from './src/people';
import { clearOutbox, loadHarness, loadSession, saveDraft, savePickedContact, saveSession } from './src/session';
import { deleteFirebaseUser } from './src/accountAuth';
import { restoreAuthSubject } from './src/firebaseAuth';
import { finishSignIn } from './src/signIn';
import { addPushTokenListener, readExpoPushToken } from './src/push';
import { UpdateBanner } from './src/UpdateBanner';

const MISSING = {
  apple_unavailable: 'Apple sign-in is not available right now.',
  google_unavailable: 'Google sign-in is not available right now.',
};
const signInNotice = (result) => {
  if (result?.error) return `Could not finish sign-in (${result.error}).`;
  if (result?.missing) return MISSING[result.missing] || 'Sign-in is not available on this device.';
  return '';
};

export default function App() {
  return (
    <SafeAreaProvider style={styles.provider}>
      <StatusBar style="dark" />
      <Root />
    </SafeAreaProvider>
  );
}

function Root() {
  const [booted, setBooted] = useState(false);
  const [inboxSettled, setInboxSettled] = useState(false);
  const [bootKey, setBootKey] = useState(0);
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [inbox, setInbox] = useState(null);
  const [notice, setNotice] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const tokenRef = useRef(null);
  const writeGen = useRef(0);
  const phase = resolveBootPhase({ booted, token, inboxSettled });

  useEffect(() => {
    if (inbox?.user) setUser(inbox.user);
  }, [inbox?.user]);

  useEffect(() => {
    setCrashUserId(user?.id || inbox?.user?.id || null);
  }, [user?.id, inbox?.user?.id]);

  // Auth expire keeps outbox (per ownerId); clears draft/pick so another account cannot see them.
  const expireSession = useCallback(() => {
    writeGen.current += 1; // drop in-flight inbox GETs for the prior session
    tokenRef.current = null;
    setToken(null); setUser(null); setInbox(null); setInboxSettled(false);
    saveSession(null).catch(() => {});
    savePickedContact(null).catch(() => {});
    saveDraft('').catch(() => {});
  }, []);
  useEffect(() => { setAuthSignOut(expireSession); return () => setAuthSignOut(null); }, [expireSession]);

  const deliverInbox = useCallback(async (current, next, { write = false } = {}) => {
    if (write) writeGen.current += 1;
    if (tokenRef.current !== current) return null;
    setInbox(next);
    if (next?.effects?.length) {
      const { armedAt } = await runNotificationEffects(next.effects);
      if (tokenRef.current !== current) return null;
      await api('/v1/effects/ack', { token: current, method: 'POST', body: { armedDigest: armedAt !== null, armedAt, effects: next.effects } });
    }
    return next;
  }, []);

  const refresh = useCallback(async () => {
    const current = tokenRef.current;
    if (!current) return null;
    const gen = writeGen.current;
    const next = await api(inboxPath(), { token: current });
    // Session switched or a write invalidated this poll — never paint another account's inbox.
    if (writeGen.current !== gen || tokenRef.current !== current) return null;
    return deliverInbox(current, next);
  }, [deliverInbox]);

  const inboxRef = useRef(null);
  useEffect(() => { inboxRef.current = inbox; }, [inbox]);

  // Never settle a blank "?" profile: seed from session user on sign-in; cold-start inbox failure → login.
  const applyInboxOnce = useCallback(async () => {
    try {
      await refresh();
      if (!tokenRef.current) return;
      setInboxSettled(true);
    } catch (error) {
      if (isAuthFailure(error)) return;
      if (!tokenRef.current) return;
      // Cold start has no seeded user yet — keep the token and settle; do not wipe login on flaky inbox.
      setInboxSettled(true);
    }
  }, [expireSession, refresh]);

  // Keep login busy until the first inbox lands (signingIn). Do not settle on an empty seed.
  const bindSession = useCallback(async (session) => {
    writeGen.current += 1; // invalidate any prior account's in-flight applyInboxOnce
    tokenRef.current = session.token;
    setToken(session.token);
    setUser(session.user);
    if (session.user) {
      const seeded = { user: session.user, contacts: [], state: { messages: [] } };
      inboxRef.current = seeded;
      setInbox(seeded);
    }
    setInboxSettled(false);
    await applyInboxOnce();
  }, [applyInboxOnce]);

  const signInDeps = useCallback(() => ({ request: api, saveSession, loadSession, refresh: bindSession }), [bindSession]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await Promise.race([prepareNotifications(), new Promise((resolve) => setTimeout(resolve, 4000))]);
        const saved = await loadSession();
        if (!alive) return;
        if (saved) {
          tokenRef.current = saved;
          setToken(saved);
          const harness = await loadHarness();
          if (harness?.id) {
            const seeded = {
              user: { id: harness.id, firstName: harness.firstName || '', onboarded: true },
              contacts: harness.friendId ? [{ id: harness.friendId, firstName: harness.friendName || harness.friendId, status: 'active' }] : [],
              state: { messages: [] },
            };
            inboxRef.current = seeded;
            setInbox(seeded);
            setUser(seeded.user);
            setInboxSettled(true);
            applyInboxOnce();
          } else {
            await applyInboxOnce();
          }
        } else {
          const restored = await restoreAuthSubject();
          if (restored?.subject && alive) {
            await finishSignIn(restored.provider, { user: restored.subject, firstName: restored.firstName || '', email: restored.email || '' }, signInDeps());
          }
        }
      } finally {
        if (alive) setBooted(true);
      }
    })();
    return () => { alive = false; };
  }, [applyInboxOnce, signInDeps, bootKey]);

  useEffect(() => {
    if (!token) return undefined;
    const handle = setInterval(() => { refresh().catch(() => {}); }, 4000);
    return () => clearInterval(handle);
  }, [refresh, token]);

  useEffect(() => {
    if (!token) return undefined;
    let alive = true, sent = null, device = null;
    const register = (next) => {
      if (!alive || !next || next === sent) return null;
      sent = next;
      return api('/v1/push-token', { token, method: 'POST', body: { token: next } }).catch((error) => { sent = null; throw error; });
    };
    (async () => {
      try { await register(await readExpoPushToken()); } catch { /* simulator / web / permission denied: in-app effects still run on open */ }
    })();
    // Reading the Expo token can re-emit the same device token, so only a new device token triggers a re-read.
    const rotated = addPushTokenListener((event) => {
      if (event?.data === device) return;
      device = event?.data;
      readExpoPushToken().then(register).catch(() => {});
    });
    return () => { alive = false; rotated?.remove?.(); };
  }, [token]);

  useEffect(() => {
    const subscription = listenForDigest(() => {
      const current = tokenRef.current;
      if (!current) return;
      api('/v1/shown', { token: current, method: 'POST', body: {} })
        .then((next) => deliverInbox(current, next, { write: true }))
        .catch(() => {});
    });
    return () => subscription.remove();
  }, [deliverInbox]);

  const onSubject = async (result) => {
    const blocked = signInNotice(result);
    if (blocked) { setNotice(blocked); return; }
    if (!result?.subject) return;
    setSigningIn(true);
    setNotice('');
    try {
      const outcome = await finishSignIn(result.provider, { user: result.subject, firstName: result.firstName || '', email: result.email || '' }, signInDeps());
      setNotice(outcome.notice);
      if (!outcome.token) {
        tokenRef.current = null;
        setToken(null);
        setUser(null);
        setInbox(null);
        setInboxSettled(false);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const onLookup = useCallback(async (raw) => {
    const code = normalizeCode(raw);
    if (!isLookupCode(code) || code === user?.id) return { found: false };
    try {
      return await api(`/v1/person?code=${encodeURIComponent(code)}`, { token: tokenRef.current });
    } catch {
      // Do not pretend a timeout/OCC failure is "not found" — ADD stays enabled for valid IDs.
      return { found: false, error: 'Could not look up that ID.' };
    }
  }, [user?.id]);

  // Optimistic: login UI immediately; push revoke is best-effort and must never block (~5s Firestore waits).
  const onLogout = () => {
    const previous = tokenRef.current;
    expireSession();
    if (previous) api('/v1/push-token', { token: previous, method: 'POST', body: { token: null } }).catch(() => {});
  };

  const onDeleteAccount = async () => {
    const current = tokenRef.current;
    if (!current) return 'Could not delete account.';
    try {
      await api('/v1/account/delete', { token: current, method: 'POST', body: {} });
    } catch {
      return 'Could not delete account.';
    }
    const authResult = await deleteFirebaseUser();
    if (!authResult.ok) {
      if (authResult.code === 'recent_login') return 'Sign in again, then delete account.';
      return 'Account data was removed. Sign-in could not be cleared.';
    }
    await clearOutbox();
    onLogout();
    return '';
  };

  const onAdd = async (raw) => {
    const code = normalizeCode(raw);
    if (!isLookupCode(code)) return 'Enter a 2-digit or 3-letter ID.';
    if (code === user?.id) return 'That is your ID.';
    try {
      setInbox(await api('/v1/contacts', { token, method: 'POST', body: { code } }));
      return '';
    } catch (error) {
      if (error.code === 'code_invalid') return 'Enter a 2-digit or 3-letter ID.';
      if (error.code === 'person_not_found') return 'No one has that ID.';
      return 'Could not add that ID.';
    }
  };

  const saveNickname = async (nickname) => {
    const next = await api('/v1/profile', { token, method: 'POST', body: { nickname } });
    if (next?.user) setUser(next.user);
    await refresh();
  };

  const retryBoot = () => {
    setBooted(false);
    setInboxSettled(false);
    setBootKey((k) => k + 1);
  };

  const sessionUser = user ?? inbox?.user ?? null;
  let body = <View style={styles.boot} />;
  // Keep login mounted with busy UI through session create (avoids a blank boot flash).
  if (signingIn || phase === 'signedOut') body = <LoginView onSubject={onSubject} notice={notice} busy={signingIn} />;
  else if (phase === 'ready') {
    body = sessionUser && sessionUser.onboarded === false
      ? <OnboardingView userId={sessionUser.id} onSaveNickname={saveNickname} onContinue={refresh} />
      // Pass the ChatScreen render's `token`, not tokenRef.current: deliverInbox drops when
      // tokenRef !== that snapshot, so a late A write after B signs in cannot paint A's inbox.
      : <ChatScreen token={token} inbox={inbox} onInbox={(next) => deliverInbox(token, next, { write: true })} onAdd={onAdd} onLookup={onLookup} onLogout={onLogout} onDeleteAccount={onDeleteAccount} />;
  }

  return (
    <SafeAreaView style={styles.frame} edges={['top', 'bottom']}>
      <ErrorBoundary key={bootKey} onRetry={retryBoot} onLogout={onLogout}>
        {body}
      </ErrorBoundary>
      <UpdateBanner />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  boot: { flex: 1, backgroundColor: paper },
  provider: { flex: 1, backgroundColor: paper },
  frame: { flex: 1, backgroundColor: paper },
});
