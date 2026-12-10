import { useEffect } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { ink, paper } from './chatTheme';
import { LOGO } from './contacts';
import { completeGoogleRedirect, signInWithGoogle } from './googleSignIn';
import { signInWithApple } from './appleSignIn';

const routeSubject = (onSubject, result) => {
  if (result?.cancelled) return;
  if (result?.missing || result?.subject || result?.provider) onSubject(result);
};

const press = (onSubject, provider, run) => async () => {
  try {
    routeSubject(onSubject, await run());
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : `${provider}_sign_in_failed`;
    onSubject({ provider, error: code });
  }
};

export function LoginView({ onSubject, notice }) {
  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    let alive = true;
    completeGoogleRedirect().then((result) => { if (alive && result?.subject) onSubject(result); }).catch(() => {});
    return () => { alive = false; };
  }, [onSubject]);

  return (
    <View style={styles.screen}>
      <Image source={LOGO} style={styles.mark} />
      <Text style={styles.title}>Zen Message</Text>
      <View style={styles.stack}>
        <Pressable testID="google-login" accessibilityRole="button" accessibilityLabel="Sign in with Google" onPress={press(onSubject, 'google', signInWithGoogle)} style={[styles.provider, styles.google]}>
          <Text style={styles.providerText}>Sign in with Google</Text>
        </Pressable>
        <Pressable testID="apple-login" accessibilityRole="button" accessibilityLabel="Sign in with Apple" onPress={press(onSubject, 'apple', signInWithApple)} style={[styles.provider, styles.apple]}>
          <Text style={[styles.providerText, styles.appleText]}>Sign in with Apple</Text>
        </Pressable>
      </View>
      {notice ? <Text testID="login-notice" style={styles.notice}>{notice}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: paper, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 },
  stack: { width: '100%', gap: 12 },
  mark: { width: 72, height: 72, borderRadius: 36, borderWidth: 1, borderColor: ink },
  title: { color: ink, fontSize: 28, lineHeight: 34, marginBottom: 8 },
  provider: { width: '100%', minHeight: 52, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  google: { backgroundColor: paper, borderColor: ink },
  apple: { backgroundColor: ink, borderColor: ink },
  providerText: { color: ink, fontSize: 17 },
  appleText: { color: paper },
  notice: { color: ink, fontSize: 15, lineHeight: 20, textAlign: 'center' },
});