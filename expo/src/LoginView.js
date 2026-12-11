import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { ink, paper } from './chatTheme';
import { LOGO } from './contacts';
import { completeGoogleRedirect, signInWithGoogle } from './googleSignIn';
import { signInWithApple } from './appleSignIn';
import { loadLastProvider } from './session';

const routeSubject = async (onSubject, result) => {
  if (result?.cancelled) return;
  if (result?.missing || result?.subject || result?.provider) await onSubject(result);
};

export function LoginView({ onSubject, notice, busy: parentBusy = false }) {
  const [pending, setPending] = useState(false);
  const [last, setLast] = useState(null);
  const busy = parentBusy || pending;

  useEffect(() => {
    let ok = true;
    loadLastProvider().then((v) => { if (ok) setLast(v); }).catch(() => {});
    return () => { ok = false; };
  }, []);

  const press = (provider, run) => async () => {
    if (busy) return;
    setPending(true);
    try {
      await routeSubject(onSubject, await run());
    } catch (error) {
      const code = typeof error?.code === 'string' && error.code
        ? error.code
        : typeof error?.code === 'number' && Number.isFinite(error.code)
          ? String(error.code)
          : `${provider}_sign_in_failed`;
      await onSubject({ provider, error: code });
    } finally {
      setPending(false);
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    let alive = true;
    completeGoogleRedirect().then((result) => { if (alive && result?.subject) onSubject(result); }).catch(() => {});
    return () => { alive = false; };
  }, [onSubject]);

  const appleFirst = last === 'apple';
  const googleBtn = (
    <Pressable testID="google-login" accessibilityRole="button" accessibilityLabel="Sign in with Google" accessibilityState={{ disabled: busy }} disabled={busy} onPress={press('google', signInWithGoogle)} style={[styles.provider, styles.google, busy && styles.dim]}>
      <Text style={styles.providerText}>Sign in with Google</Text>
    </Pressable>
  );
  const appleBtn = (
    <Pressable testID="apple-login" accessibilityRole="button" accessibilityLabel="Sign in with Apple" accessibilityState={{ disabled: busy }} disabled={busy} onPress={press('apple', signInWithApple)} style={[styles.provider, styles.apple, busy && styles.dim]}>
      <Text style={[styles.providerText, styles.appleText]}>Sign in with Apple</Text>
    </Pressable>
  );

  return (
    <View style={styles.screen}>
      <Image source={LOGO} style={styles.mark} />
      <Text style={styles.title}>Zen Message</Text>
      {last ? <Text testID="last-provider-hint" style={styles.hint}>Last signed in with {last === 'apple' ? 'Apple' : 'Google'}</Text> : null}
      <View style={styles.stack}>{appleFirst ? <>{appleBtn}{googleBtn}</> : <>{googleBtn}{appleBtn}</>}</View>
      {busy ? (
        <View testID="login-busy" style={styles.busy}>
          <ActivityIndicator color={ink} />
          <Text style={styles.busyText}>Signing you in…</Text>
        </View>
      ) : null}
      {!busy && notice ? <Text testID="login-notice" style={styles.notice}>{notice}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: paper, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 },
  stack: { width: '100%', gap: 12 },
  mark: { width: 72, height: 72, borderRadius: 36, borderWidth: 1, borderColor: ink },
  title: { color: ink, fontSize: 28, lineHeight: 34, marginBottom: 8 },
  hint: { color: '#6a6a6a', fontSize: 15, lineHeight: 20, marginTop: -4 },
  provider: { width: '100%', minHeight: 52, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  google: { backgroundColor: paper, borderColor: ink },
  apple: { backgroundColor: ink, borderColor: ink },
  dim: { opacity: 0.45 },
  providerText: { color: ink, fontSize: 17 },
  appleText: { color: paper },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  busyText: { color: ink, fontSize: 15, lineHeight: 20 },
  notice: { color: ink, fontSize: 15, lineHeight: 20, textAlign: 'center' },
});
