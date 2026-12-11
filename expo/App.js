import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { signInWithCustomToken } from 'firebase/auth';
import { deleteAccount, signInWithProvider, signOutUser } from './src/data/auth';
import { useAuthUser } from './src/data/useAuthUser';
import { useInbox } from './src/data/useInbox';
import {
  addContact, lookup, registerPushToken, saveNickname, unregisterPushToken,
} from './src/data/actions';
import { firebaseAuth } from './src/data/firebase';
import { LoginView } from './src/LoginView';
import { OnboardingView } from './src/OnboardingView';
import { cancelArmedDigest, prepareNotifications } from './src/notify';
import { paper } from './src/chatTheme';
import { ErrorBoundary, SafeMode, resolveBootPhase, safeDetail } from './src/boot';
import { ChatScreen } from './src/ChatScreen';
import { event, installRelease, recordCrashError, setCrashUserId } from './src/telemetry';
import { isLookupCode, normalizeCode } from './src/people';
import { clearHarnessToken, clearOutbox, loadHarness, saveDraft, savePickedContact } from './src/session';
import { addPushTokenListener, readExpoPushToken } from './src/push';
import { UpdateBanner } from './src/UpdateBanner';
import { runningLabel, withSignInDiag } from './src/appUpdate';

const MISSING = {
  apple_unavailable: 'Apple sign-in is not available right now.',
  google_unavailable: 'Google sign-in is not available right now.',
};
const signInNotice = (result) => {
  if (result?.error) return `Could not finish sign-in (${result.error}).`;
  if (result?.missing) return MISSING[result.missing] || 'Sign-in is not available on this device.';
  return '';
};
const signInDiagLabel = () => runningLabel(
  Constants.expoConfig,
  Updates.createdAt,
  Updates.updateId,
  Constants.nativeBuildVersion,
);
const showSignInNotice = (notice) => withSignInDiag(notice, signInDiagLabel());

export default function App() {
  return (
    <SafeAreaProvider style={styles.provider}>
      <StatusBar style="dark" />
      <Root />
    </SafeAreaProvider>
  );
}

function Root() {
  const [prepDone, setPrepDone] = useState(false);
  const [bootKey, setBootKey] = useState(0);
  const [notice, setNotice] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const { uid, ready: authReady } = useAuthUser();

  useEffect(() => { installRelease(); }, []);

  // Any auth teardown must clear unscoped draft/pick so the next account cannot restore them.
  const prevUid = useRef(undefined);
  useEffect(() => {
    if (prevUid.current && !uid) {
      savePickedContact(null).catch(() => {});
      saveDraft('').catch(() => {});
    }
    prevUid.current = uid;
  }, [uid]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await Promise.race([prepareNotifications(), new Promise((r) => setTimeout(r, 4000))]);
        await cancelArmedDigest();
        const harness = await loadHarness();
        if (harness?.customToken && alive) {
          const auth = firebaseAuth();
          if (auth) {
            try {
              await signInWithCustomToken(auth, harness.customToken);
              await clearHarnessToken();
            } catch { /* sim seed may be stale */ }
          }
        }
      } finally {
        if (alive) setPrepDone(true);
      }
    })();
    return () => { alive = false; };
  }, [bootKey]);

  const onSubject = async (result) => {
    const blocked = signInNotice(result);
    if (blocked) {
      event('sign_in.provider_sheet', { ok: false, code: result?.error || result?.missing || 'blocked' });
      setNotice(showSignInNotice(blocked));
      return;
    }
    if (result?.cancelled) {
      event('sign_in.provider_sheet', { ok: false, code: 'cancelled' });
      return;
    }
    event('sign_in.provider_sheet', { ok: true, code: result?.provider || '' });
    setSigningIn(true);
    setNotice('');
    try {
      // Providers should return idToken (P2); Google iOS may already be on Firebase without one — mint from currentUser.
      let payload = result;
      if (!payload?.idToken) {
        const user = firebaseAuth()?.currentUser;
        if (user && !user.isAnonymous) {
          payload = {
            ...payload,
            idToken: await user.getIdToken(),
            firstName: payload?.firstName || user.displayName?.split(/\s+/)[0] || '',
          };
        }
      }
      if (!payload?.idToken) {
        const code = `${result?.provider || 'sign_in'}_no_token`;
        recordCrashError(Object.assign(new Error(code), { code }), 'SignIn');
        setNotice(showSignInNotice(signInNotice({ error: code })));
        return;
      }
      const outcome = await signInWithProvider(payload);
      if (outcome?.notice) {
        recordCrashError(Object.assign(new Error(outcome.notice), { code: 'sign_in_notice' }), 'SignIn');
        setNotice(showSignInNotice(outcome.notice));
      }
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : 'sign_in_failed';
      recordCrashError(error instanceof Error ? error : Object.assign(new Error(code), { code }), 'SignIn');
      setNotice(showSignInNotice(signInNotice({ error: code })));
    } finally {
      setSigningIn(false);
    }
  };

  // Clear chrome immediately; revoke push while still authenticated, then sign out.
  const onLogout = () => {
    savePickedContact(null).catch(() => {});
    saveDraft('').catch(() => {});
    void (async () => {
      try {
        const t = await readExpoPushToken();
        if (t) await unregisterPushToken(t);
      } catch { /* simulator / web / permission denied */ }
      await signOutUser();
    })();
  };

  const onDeleteAccount = async () => {
    const message = await deleteAccount();
    if (message) return message;
    await clearOutbox();
    savePickedContact(null).catch(() => {});
    saveDraft('').catch(() => {});
    return '';
  };

  const retryBoot = () => {
    setPrepDone(false);
    setBootKey((k) => k + 1);
  };

  // key={uid||'out'} remounts Session so useInbox never keeps the prior account's snapshots.
  return (
    <SafeAreaView style={styles.frame} edges={['top', 'bottom']}>
      <ErrorBoundary key={bootKey} onRetry={retryBoot} onLogout={onLogout}>
        <Session
          key={uid || 'out'}
          uid={uid}
          prepDone={prepDone}
          authReady={authReady}
          signingIn={signingIn}
          notice={notice}
          onSubject={onSubject}
          onLogout={onLogout}
          onDeleteAccount={onDeleteAccount}
          onRetryBoot={retryBoot}
        />
      </ErrorBoundary>
      <UpdateBanner />
    </SafeAreaView>
  );
}

function Session({
  uid, prepDone, authReady, signingIn, notice, onSubject, onLogout, onDeleteAccount, onRetryBoot,
}) {
  const [holdOnboarding, setHoldOnboarding] = useState(false);
  const { inbox, ready: inboxReady, error: inboxError } = useInbox(uid);
  // Inbox listener errors must not leave BootPhase loading (blank paper View) — R19.
  const phase = resolveBootPhase({
    booted: prepDone && authReady,
    uid,
    inboxReady: Boolean(uid) && inboxReady,
    crashed: Boolean(inboxError),
  });

  useEffect(() => {
    setCrashUserId(uid || null);
  }, [uid]);

  useEffect(() => {
    if (!uid || !inboxReady) return;
    event('sign_in.first_snapshot', { ok: !inboxError, code: inboxError?.code || '' });
  }, [uid, inboxReady]); // once per Session remount (key=uid)

  // Keep the share-ID step after saveNickname flips onboarded via the listener.
  useEffect(() => {
    if (!uid) { setHoldOnboarding(false); return; }
    if (inbox?.user?.onboarded === false) setHoldOnboarding(true);
  }, [uid, inbox?.user?.onboarded]);

  useEffect(() => {
    if (!uid) return undefined;
    let alive = true, sent = null, device = null;
    const register = (next) => {
      if (!alive || !next || next === sent) return null;
      sent = next;
      return registerPushToken(next).catch((error) => { sent = null; throw error; });
    };
    (async () => {
      try { await register(await readExpoPushToken()); } catch { /* simulator / web / permission denied */ }
    })();
    // Reading the Expo token can re-emit the same device token, so only a new device token triggers a re-read.
    const rotated = addPushTokenListener((event) => {
      if (event?.data === device) return;
      device = event?.data;
      readExpoPushToken().then(register).catch(() => {});
    });
    return () => { alive = false; rotated?.remove?.(); };
  }, [uid]);

  const onLookup = useCallback(async (raw) => {
    const code = normalizeCode(raw);
    if (!isLookupCode(code) || code === uid) return { found: false };
    try {
      return await lookup(code);
    } catch {
      return { found: false, error: 'Could not look up that ID.' };
    }
  }, [uid]);

  const onAdd = async (raw) => {
    const code = normalizeCode(raw);
    if (!isLookupCode(code)) return 'Enter a 2-digit or 3-letter ID.';
    if (code === uid) return 'That is your ID.';
    try {
      await addContact(code);
      return '';
    } catch (error) {
      if (error.code === 'code_invalid' || error.code === 'invalid-argument') return 'Enter a 2-digit or 3-letter ID.';
      if (error.code === 'person_not_found' || error.code === 'not-found') return 'No one has that ID.';
      return 'Could not add that ID.';
    }
  };

  const onSaveNickname = async (nickname) => {
    await saveNickname(nickname);
  };

  const sessionUser = inbox?.user ?? null;
  let body = <View style={styles.boot} />;
  if (phase === 'safe') body = <SafeMode onRetry={onRetryBoot} onLogout={onLogout} detail={safeDetail(inboxError)} />;
  else if (signingIn || phase === 'signedOut') body = <LoginView onSubject={onSubject} notice={notice} busy={signingIn} />;
  else if (phase === 'ready') {
    body = holdOnboarding && sessionUser
      ? <OnboardingView userId={sessionUser.id} onSaveNickname={onSaveNickname} onContinue={() => setHoldOnboarding(false)} />
      : <ChatScreen inbox={inbox} onAdd={onAdd} onLookup={onLookup} onLogout={onLogout} onDeleteAccount={onDeleteAccount} />;
  }
  return body;
}

const styles = StyleSheet.create({
  boot: { flex: 1, backgroundColor: paper },
  provider: { flex: 1, backgroundColor: paper },
  frame: { flex: 1, backgroundColor: paper },
});
