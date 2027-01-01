import { Component, useEffect, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { selfHeal } from './silentUpdate';
import { useTheme } from './chatTheme';
import { LOGO } from './contacts';
import { boundaryStateFromError, safeDetail, stackTop } from './bootPhase';
import { recordCrashError } from './telemetry';
import { reportClientError, setTelemetryScreen } from './deviceTelemetry';

export { resolveBootPhase, safeDetail, stackTop } from './bootPhase';

/** Looks for a newer update in the background and reloads into it once per update id. */
function useSelfHeal() {
  const [status, setStatus] = useState(Platform.OS === 'web' ? 'none' : 'looking');
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let live = true;
    selfHeal(Updates, { storage: AsyncStorage, runningId: Updates.updateId, platform: Platform.OS })
      .then((result) => { if (live && result !== 'reloading') setStatus('nofix'); })
      .catch(() => { if (live) setStatus('none'); });
    return () => { live = false; };
  }, []);
  return status;
}

export function SafeMode({ onRetry, onLogout, detail, stack }) {
  const { styles: s } = useTheme(makeStyles);
  const [showStack, setShowStack] = useState(false);
  const heal = useSelfHeal();
  return (
    <View testID="safe-mode" style={s.screen}>
      <Image source={LOGO} style={s.mark} />
      <Text style={s.title}>Couldn't load</Text>
      {detail ? <Text testID="safe-detail" style={s.detail}>{detail}</Text> : null}
      {stack ? <Pressable testID="safe-stack-toggle" accessibilityRole="button" onPress={() => setShowStack((v) => !v)} hitSlop={8}><Text style={s.stackToggle}>{showStack ? 'Hide details' : 'Details'}</Text></Pressable> : null}
      {stack && showStack ? <Text testID="safe-stack" selectable style={s.stack}>{stack}</Text> : null}
      {heal === 'looking' ? <Text testID="safe-heal" style={s.heal}>Looking for a fix…</Text> : heal === 'nofix' ? <Text testID="safe-heal" style={s.heal}>No fix yet</Text> : null}
      <Pressable testID="safe-retry" accessibilityRole="button" accessibilityLabel="Retry" onPress={onRetry} style={[s.btn, s.ink]}><Text style={s.inkText}>Retry</Text></Pressable>
      <Pressable testID="safe-logout" accessibilityRole="button" accessibilityLabel="Log out" onPress={onLogout} style={s.btn}><Text style={s.text}>Log out</Text></Pressable>
    </View>
  );
}

/** Catches render/lifecycle throws → SafeMode (BootPhase safe). */
export class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return boundaryStateFromError(error); }
  componentDidCatch(error) { recordCrashError(error); setTelemetryScreen('couldnt-load'); void reportClientError(error, { kind: 'render', fatal: true }); }
  reset = () => { this.setState({ error: null }); this.props.onRetry?.(); };
  render() {
    if (this.state.error) return <SafeMode onRetry={this.reset} onLogout={this.props.onLogout} detail={safeDetail(this.state.error)} stack={stackTop(this.state.error) ? String(this.state.error?.stack || '').split('\n').slice(0, 8).join('\n') : ''} />;
    return this.props.children;
  }
}

const makeStyles = ({ ink, paper }) => StyleSheet.create({
  screen: { flex: 1, width: '100%', backgroundColor: paper, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 },
  mark: { width: 72, height: 72, borderRadius: 36, borderWidth: 1, borderColor: ink },
  title: { color: ink, fontSize: 28, lineHeight: 34, marginBottom: 8 },
  detail: { color: ink, fontSize: 13, lineHeight: 18, textAlign: 'center', opacity: 0.7, marginBottom: 4 },
  stackToggle: { color: ink, fontSize: 13, opacity: 0.7, textDecorationLine: 'underline' },
  heal: { color: ink, fontSize: 13, lineHeight: 18, opacity: 0.6 },
  stack: { color: ink, fontSize: 11, lineHeight: 15, opacity: 0.7, alignSelf: 'stretch' },
  btn: { width: '100%', maxWidth: 360, minHeight: 52, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: ink, backgroundColor: paper },
  ink: { backgroundColor: ink },
  text: { color: ink, fontSize: 17 },
  inkText: { color: paper, fontSize: 17 },
});
