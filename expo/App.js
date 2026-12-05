import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { api, inboxPath } from './src/api';
import { LoginView } from './src/LoginView';
import { OnboardingView } from './src/OnboardingView';
import { listenForDigest, prepareNotifications, runNotificationEffects } from './src/notify';
import { ink, paper } from './src/chatTheme';
import { APPLIED_UPDATE_KEY, noticeForLaunch, UPDATE_NOTICE_MS } from './src/appUpdate';
import { ErrorBoundary, resolveBootPhase } from './src/boot';
import { ChatScreen } from './src/ChatScreen';
import { hasConfusingCharacter, isCode, normalizeCode } from './src/people';
import { clearOutbox, loadSession, saveDraft, savePickedContact, saveSession } from './src/session';
import { deleteFirebaseUser } from './src/accountAuth';
import { restoreAuthSubject } from './src/firebaseAuth';
import { finishSignIn } from './src/signIn';
import { addPushTokenListener, readExpoPushToken } from './src/push';

const MISSING = {
  apple_capability: 'Apple sign-in needs the Apple capability on this device.',
  apple_unavailable: 'Apple sign-in is not available in this browser.',
  google_unavailable: 'Google sign-in is not available in this browser.',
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
  const [updateNotice, setUpdateNotice] = useState('');
  const tokenRef = useRef(null);
  const writeGen = useRef(0);
  const phase = resolveBootPhase({ booted, token, inboxSettled });

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const last = await AsyncStorage.getItem(APPLIED_UPDATE_KEY);
        const text = noticeForLaunch({ updateId: Updates.updateId, isEmbeddedLaunch: Updates.isEmbeddedLaunch, lastShownId: last });
        if (!text || !alive) return;
        setUpdateNotice(text);
        await AsyncStorage.setItem(APPLIED_UPDATE_KEY, Updates.updateId);
        setTimeout(() => { if (alive) setUpdateNotice(''); }, UPDATE_NOTICE_MS);
      } catch { /* Updates unavailable (web, tests) */ }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (inbox?.user) setUser(inbox.user);
  }, [inbox?.user]);

  const deliverInbox = useCallback(async (current, next, { write = false } = {}) => {
    if (write) writeGen.current += 1;
    setInbox(next);
    if (next?.effects?.length) {
      const { armedAt } = await runNotificationEffects(next.effects);
      await api('/v1/effects/ack', { token: current, method: 'POST', body: { armedDigest: armedAt !== null, armedAt, effects: next.effects } });
    }
    return next;
  }, []);

  const refresh = useCallback(async () => {
    const current = tokenRef.current;
    if (!current) return null;
    const gen = writeGen.current;
    const next = await api(inboxPath(), { token: current });
    if (writeGen.current !== gen) return null;
    return deliverInbox(current, next);
  }, [deliverInbox]);

  // Mark inbox applied once (payload, empty, or null on failure) before BootPhase ready.
  const applyInboxOnce = useCallback(async () => {
    try { await refresh(); setInboxSettled(true); }
    catch (error) { if (error?.code === 'sign_in_required') throw error; setInbox(null); setInboxSettled(true); }
  }, [refresh]);

  const bindSession = useCallback(async (session) => {
    tokenRef.current = session.token;
    setToken(session.token);
    setUser(session.user);
    setInboxSettled(false);
    await applyInboxOnce();
  }, [applyInboxOnce]);

  const signInDeps = useCallback(() => ({ request: api, saveSession, loadSession, refresh: bindSession }), [bindSession]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await Promise.race([prepareNotifications(), new Promise((resolve) => setTimeout(resolve, 4000))]);
        let saved = await loadSession();
        if (!alive) return;
        if (saved) {
          tokenRef.current = saved;
          setToken(saved);
          try {
            await applyInboxOnce();
          } catch (error) {
            if (error?.code === 'sign_in_required') {
              tokenRef.current = null;
              setToken(null);
              setInboxSettled(false);
              await saveSession(null);
              saved = null;
            }
          }
        }
        if (!saved && alive) {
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
    let alive = true;
    (async () => {
      try {
        const pushToken = await readExpoPushToken();
        if (alive && pushToken) await api('/v1/push-token', { token, method: 'POST', body: { token: pushToken } });
      } catch { /* simulator / web / permission denied: in-app effects still run on open */ }
    })();
    const rotated = addPushTokenListener(() => {
      readExpoPushToken().then((next) => next && alive && api('/v1/push-token', { token, method: 'POST', body: { token: next } })).catch(() => {});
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
    if (result.missing) {
      setNotice(MISSING[result.missing] || 'Sign-in is not available on this device.');
      return;
    }
    const outcome = await finishSignIn(result.provider, { user: result.subject, firstName: result.firstName || '', email: result.email || '' }, signInDeps());
    setNotice(outcome.notice);
    if (!outcome.token) {
      tokenRef.current = null;
      setToken(null);
      setUser(null);
      setInboxSettled(false);
    }
  };

  const onLookup = useCallback(async (raw) => {
    const code = normalizeCode(raw);
    if (!isCode(code) || code === user?.id) return { found: false };
    try {
      return await api(`/v1/person?code=${encodeURIComponent(code)}`, { token: tokenRef.current });
    } catch {
      return { found: false };
    }
  }, [user?.id]);

  const onLogout = async () => {
    if (tokenRef.current) await api('/v1/push-token', { token: tokenRef.current, method: 'POST', body: { token: null } }).catch(() => {});
    await saveSession(null);
    await savePickedContact(null);
    await saveDraft('');
    await clearOutbox();
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    setInbox(null);
    setInboxSettled(false);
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
    await onLogout();
    return '';
  };

  const onAdd = async (raw) => {
    const code = normalizeCode(raw);
    if (hasConfusingCharacter(code)) return '1, I, and L are not used.';
    if (!isCode(code)) return 'Enter a 3-character ID.';
    if (code === user?.id) return 'That is your ID.';
    try {
      setInbox(await api('/v1/contacts', { token, method: 'POST', body: { code } }));
      return '';
    } catch (error) {
      if (error.code === 'code_invalid') return '1, I, and L are not used.';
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
  if (phase === 'signedOut') body = <LoginView onSubject={onSubject} notice={notice} />;
  else if (phase === 'ready') {
    body = sessionUser && sessionUser.onboarded === false
      ? <OnboardingView userId={sessionUser.id} onSaveNickname={saveNickname} onContinue={refresh} />
      : <ChatScreen token={token} inbox={inbox} onInbox={(next) => deliverInbox(token, next, { write: true })} onAdd={onAdd} onLookup={onLookup} onLogout={onLogout} onDeleteAccount={onDeleteAccount} />;
  }

  return (
    <SafeAreaView style={styles.frame} edges={['top', 'bottom']}>
      <ErrorBoundary key={bootKey} onRetry={retryBoot} onLogout={onLogout}>
        {body}
      </ErrorBoundary>
      {updateNotice ? <View testID="app-update-notice" style={styles.updateNotice} pointerEvents="none"><Text style={styles.updateNoticeText}>{updateNotice}</Text></View> : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  boot: { flex: 1, backgroundColor: paper },
  provider: { flex: 1, backgroundColor: paper },
  frame: { flex: 1, backgroundColor: paper },
  updateNotice: { position: 'absolute', left: 24, right: 24, bottom: 24, alignItems: 'center', zIndex: 20 },
  updateNoticeText: { color: ink, backgroundColor: paper, borderWidth: 1, borderColor: ink, paddingHorizontal: 14, paddingVertical: 8, fontSize: 14, lineHeight: 18 },
});
