import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme, tap } from './chatTheme';
import { LOGO } from './contacts';
import { signInWithGoogle } from './googleSignIn';
import { signInWithApple } from './appleSignIn';
import { nextSignInPhase } from './signInPhase';
import { loadLastProvider } from './session';

const routeSubject = async (onSubject, result) => {
  if (result?.cancelled) return;
  if (result?.missing || result?.subject || result?.provider) await onSubject(result);
};

// Official marks: Google "G" (four brand colours) and the Apple logo.
const GOOGLE_G = [
  ['M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z', '#4285F4'],
  ['M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z', '#34A853'],
  ['M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z', '#FBBC05'],
  ['M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z', '#EA4335'],
];
const APPLE = 'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701';

function ProviderLogo({ id, color }) {
  if (id === 'google') return <Svg width={21} height={21} viewBox="0 0 24 24">{GOOGLE_G.map(([d, fill]) => <Path key={fill} d={d} fill={fill} />)}</Svg>;
  return <Svg width={20} height={23} viewBox="0 0 24 24" style={styles0.appleLogo}><Path d={APPLE} fill={color} /></Svg>;
}
const styles0 = StyleSheet.create({ appleLogo: { marginTop: -3 } });

// Sign-in providers. primary: the one row of half-width pills, platform-native first. secondary: a smaller group below an
// "or" divider (LINE, phone number) once those exist; empty groups are not rendered.
const PROVIDERS = {
  apple: { name: 'Apple', label: 'Continue with Apple', run: signInWithApple, solid: true },
  google: { name: 'Google', label: 'Continue with Google', run: signInWithGoogle },
};
// Apple sign-in is native on iOS and a popup on web; on Android it has no flow, so Android offers Google only.
const PRIMARY = Platform.OS === 'android' ? ['google'] : Platform.OS === 'ios' ? ['apple', 'google'] : ['google', 'apple'];
const SECONDARY = [];

export function LoginView({ onSubject, notice, busy: parentBusy = false }) {
  const [phase, setPhase] = useState('idle');
  const [last, setLast] = useState(null);
  const send = (event) => setPhase((current) => nextSignInPhase(current, event));
  // "Signing in…" only once the provider handed back a credential (or the parent is exchanging it), never while its sheet is open.
  const signing = parentBusy || phase === 'signing', locked = parentBusy || phase !== 'idle', { ink, paper, styles } = useTheme(makeStyles);
  useEffect(() => {
    let ok = true;
    loadLastProvider().then((v) => { if (ok) setLast(v); }).catch(() => {});
    return () => { ok = false; };
  }, []);
  const primary = last === 'apple' || last === 'google' ? [last, ...PRIMARY.filter((id) => id !== last)] : PRIMARY;

  const press = (provider, run) => async () => {
    if (locked) return;
    send('press');
    try {
      await routeSubject(onSubject, await run(() => send('credential')));
    } catch (error) {
      const code = typeof error?.code === 'string' && error.code
        ? error.code
        : typeof error?.code === 'number' && Number.isFinite(error.code)
          ? String(error.code)
          : provider + '_sign_in_failed';
      await onSubject({ provider, error: code });
    } finally {
      send('settled');
    }
  };

  const pill = (id, small) => {
    const p = PROVIDERS[id];
    return (
      <Pressable key={id} testID={`${id}-login`} accessibilityRole="button" accessibilityLabel={p.label} accessibilityState={{ disabled: locked, busy: signing }} disabled={locked} onPress={press(id, p.run)} style={tap(styles.pill, small ? styles.small : styles.half, p.solid ? styles.solid : styles.outlined, signing && styles.dim)}>
        <ProviderLogo id={id} color={p.solid ? paper : ink} />
        <Text style={[styles.pillText, small && styles.smallText, p.solid && styles.solidText]}>{p.name}</Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.screen}>
      <Image source={LOGO} style={styles.mark} />
      <Text style={styles.title}>Zen Message</Text>
      {last ? <Text testID="last-provider-hint" style={styles.hint}>Last signed in with {last === 'apple' ? 'Apple' : 'Google'}</Text> : null}
      <View style={styles.row}>{primary.map((id) => pill(id))}</View>
      {SECONDARY.length ? <View style={styles.or}><View style={styles.orLine} /><Text style={styles.orText}>or</Text><View style={styles.orLine} /></View> : null}
      {SECONDARY.length ? <View style={styles.row}>{SECONDARY.map((id) => pill(id, true))}</View> : null}
      {signing ? (
        <View testID="login-busy" style={styles.busy}>
          <ActivityIndicator color={ink} />
          <Text style={styles.busyText}>Signing you in…</Text>
        </View>
      ) : null}
      {!signing && notice ? <Text testID="login-notice" style={styles.notice}>{notice}</Text> : null}
    </View>
  );
}

const makeStyles = ({ ink, paper, well, rule, quiet, mode }) => StyleSheet.create({
  screen: { flex: 1, width: '100%', backgroundColor: paper, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 },
  mark: { width: 72, height: 72, borderRadius: 36, borderWidth: 1, borderColor: ink },
  title: { color: ink, fontSize: 28, lineHeight: 34, marginBottom: 14 },
  hint: { color: quiet, fontSize: 15, lineHeight: 20, marginBottom: 4 },
  row: { width: '100%', maxWidth: 288, flexDirection: 'row', gap: 12 },
  pill: { minHeight: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 12 },
  half: { flex: 1 },
  solid: { backgroundColor: ink },
  outlined: { backgroundColor: mode === 'dark' ? well : paper, borderWidth: 1, borderColor: mode === 'dark' ? rule : ink },
  pillText: { color: ink, fontSize: 17, fontWeight: '500' },
  solidText: { color: paper },
  small: { minHeight: 44 },
  smallText: { fontSize: 15 },
  or: { width: '100%', maxWidth: 288, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 },
  orLine: { flex: 1, height: 1, backgroundColor: rule },
  orText: { color: quiet, fontSize: 15 },
  dim: { opacity: 0.45 },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  busyText: { color: ink, fontSize: 15, lineHeight: 20 },
  notice: { color: ink, fontSize: 15, lineHeight: 20, textAlign: 'center' },
});
