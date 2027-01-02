import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { signInWithCustomToken } from './src/data/firebase';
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
import * as Notifications from 'expo-notifications';
import { watchForegroundReconnect, watchNotificationOpenReconnect } from './src/data/reconnect';
import { useTheme } from './src/chatTheme';
import { ErrorBoundary, SafeMode, resolveBootPhase, safeDetail } from './src/boot';
import { ChatScreen } from './src/ChatScreen';
import { installRelease, recordCrashError, setCrashUserId, withDiag } from './src/telemetry';
import { setTelemetryUid } from './src/deviceTelemetry';
import { isLookupCode, normalizeCode } from './src/people';
import { testSignIn } from './src/testSignIn';
import { clearHarnessToken, clearHarnessPassword, clearOutbox, loadHarness, clearDrafts, savePickedContact, setCacheUid } from './src/session';
import { addPushTokenListener, readExpoPushToken } from './src/push';
import { SilentUpdates, UpdatedNotice } from './src/SilentUpdates';
import { runningLabel } from './src/appUpdate';
import { useFont } from './src/fontPrefs';
import DevFrostSwitcher from './src/devComposerSwitch'; // TEMP-COMPOSER
const MISSING = {
  apple_unavailable: 'Apple sign-in is not available right now.',
  google_unavailable: 'Google sign-in is not available right now.',
};
const signInNotice = (result) => {
  if (result?.error) return `Could not finish sign-in (${result.error}).`;
  if (result?.missing) return MISSING[result.missing] || 'Sign-in is not available on this device.';
  return '';
};
const releaseLabel = () => runningLabel(
  Constants.expoConfig, Updates.createdAt, Updates.updateId, Constants.nativeBuildVersion,
);

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <Root />
      <DevFrostSwitcher /> {/* TEMP-COMPOSER */}
    </SafeAreaProvider>
  );
}

function Root() {
  useFont();
  const [prepDone, setPrepDone] = useState(false), { paper } = useTheme(), [bootKey, setBootKey] = useState(0), [notice, setNotice] = useState(''), [signingIn, setSigningIn] = useState(false);
  const { uid, ready: authReady } = useAuthUser();

  // Firestore's long-poll connection can go stale while iOS keeps the app in the background: reconnect on every
  // return to the foreground and on every notification tap, so new messages show immediately.
  useEffect(() => {
    const stopState = watchForegroundReconnect(AppState);
    const stopTap = watchNotificationOpenReconnect(Notifications);
    return () => { stopState(); stopTap(); };
  }, []);

  useEffect(() => {
    const expo = Constants.expoConfig;
    installRelease({
      app: expo?.version || '', build: Constants.nativeBuildVersion || expo?.ios?.buildNumber || '',
      updateId: Updates.updateId || '', channel: Updates.channel || 'production', label: releaseLabel(),
    });
  }, []);

  useEffect(() => { setTelemetryUid(uid); }, [uid]);

  // Any auth teardown must clear unscoped draft/pick so the next account cannot restore them.
  const prevUid = useRef(undefined);
  useEffect(() => {
    setCacheUid(uid);
    if (prevUid.current && !uid) {
      savePickedContact(null).catch(() => {});
      clearDrafts().catch(() => {});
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
        // Test-only sign-in (emulator/simulator smoke runs). Debug bundles only: release and OTA
        // bundles have __DEV__ === false, so production installs never read these harness fields.
        if (__DEV__ && harness?.email && harness?.password && alive) {
          const auth = firebaseAuth();
          if (auth) {
            try {
              await testSignIn(auth, harness.email, harness.password);
            } catch { /* test seed may be stale */ }
            await clearHarnessPassword();
          }
        } else if (__DEV__ && harness?.customToken && alive) {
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
    if (blocked || result?.cancelled) {
      if (blocked) setNotice(withDiag(blocked));
      return;
    }
    setSigningIn(true);
    setNotice('');
    const fail = (code, err) => {
      recordCrashError(err || Object.assign(new Error(code), { code }), 'SignIn');
      setNotice(withDiag(signInNotice({ error: code })));
    };
    try {
      let payload = result;
      if (!payload?.idToken) {
        const user = firebaseAuth()?.currentUser;
        if (user && !user.isAnonymous) {
          payload = { ...payload, idToken: await user.getIdToken(), firstName: payload?.firstName || user.displayName?.split(/\s+/)[0] || '' };
        }
      }
      if (!payload?.idToken) { fail(`${result?.provider || 'sign_in'}_no_token`); return; }
      const outcome = await signInWithProvider(payload);
      if (outcome?.notice) fail('sign_in_notice', Object.assign(new Error(outcome.notice), { code: 'sign_in_notice' }));
    } catch (error) {
      fail(typeof error?.code === 'string' ? error.code : 'sign_in_failed', error instanceof Error ? error : undefined);
    } finally {
      setSigningIn(false);
    }
  };

  // Clear chrome immediately; revoke push while still authenticated, then sign out.
  const onLogout = () => {
    savePickedContact(null).catch(() => {});
    clearDrafts().catch(() => {});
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
    clearDrafts().catch(() => {});
    return '';
  };

  const retryBoot = () => {
    setPrepDone(false);
    setBootKey((k) => k + 1);
  };

  // key={uid||'out'} remounts Session so useInbox never keeps the prior account's snapshots.
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: paper }} edges={['top']}>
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
      <SilentUpdates />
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

  // The server can still reject a request after it showed on this device; say so, since the add screen has closed.
  const onLateFailure = () => addFailed.current?.();
  const addFailed = useRef(null);
  const onAdd = async (raw) => {
    const code = normalizeCode(raw);
    if (!isLookupCode(code)) return { error: 'Enter a 2-digit or 3-letter ID.' };
    if (code === uid) return { error: 'That is your ID.' };
    try {
      return { id: await addContact(code, { onLateFailure }) };
    } catch (error) {
      if (error.code === 'code_invalid' || error.code === 'invalid-argument') return { error: 'Enter a 2-digit or 3-letter ID.' };
      if (error.code === 'person_not_found' || error.code === 'not-found') return { error: 'No one has that ID.' };
      if (error.code === 'blocked') return { error: 'You blocked that person. Unblock them in your profile menu.' };
      return { error: 'Could not add that ID.' };
    }
  };

  const onSaveNickname = async (nickname) => {
    await saveNickname(nickname);
  };

  const sessionUser = inbox?.user ?? null;
  let body = <View style={{ flex: 1 }} />;
  if (phase === 'safe') body = <SafeMode onRetry={onRetryBoot} onLogout={onLogout} detail={safeDetail(inboxError)} />;
  else if (signingIn || phase === 'signedOut') body = <LoginView onSubject={onSubject} notice={notice} busy={signingIn} />;
  else if (phase === 'ready') {
    body = holdOnboarding && sessionUser
      ? <OnboardingView userId={sessionUser.id} onSaveNickname={onSaveNickname} onContinue={() => setHoldOnboarding(false)} />
      : <ChatScreen inbox={inbox} onAdd={onAdd} addFailed={addFailed} onLookup={onLookup} onLogout={onLogout} onDeleteAccount={onDeleteAccount} />;
  }
  return (
    <Fragment>
      {body}
      <UpdatedNotice ready={phase !== 'loading'} />
    </Fragment>
  );
}
