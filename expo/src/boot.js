import { Component } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from './chatTheme';
import { LOGO } from './contacts';
import { boundaryStateFromError, safeDetail } from './bootPhase';
import { recordCrashError } from './telemetry';

export { resolveBootPhase, safeDetail } from './bootPhase';

export function SafeMode({ onRetry, onLogout, detail }) {
  const { styles: s } = useTheme(makeStyles);
  return (
    <View testID="safe-mode" style={s.screen}>
      <Image source={LOGO} style={s.mark} />
      <Text style={s.title}>Couldn't load</Text>
      {detail ? <Text testID="safe-detail" style={s.detail}>{detail}</Text> : null}
      <Pressable testID="safe-retry" accessibilityRole="button" accessibilityLabel="Retry" onPress={onRetry} style={[s.btn, s.ink]}><Text style={s.inkText}>Retry</Text></Pressable>
      <Pressable testID="safe-logout" accessibilityRole="button" accessibilityLabel="Log out" onPress={onLogout} style={s.btn}><Text style={s.text}>Log out</Text></Pressable>
    </View>
  );
}

/** Catches render/lifecycle throws → SafeMode (BootPhase safe). */
export class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return boundaryStateFromError(error); }
  componentDidCatch(error) { recordCrashError(error); }
  reset = () => { this.setState({ error: null }); this.props.onRetry?.(); };
  render() {
    if (this.state.error) return <SafeMode onRetry={this.reset} onLogout={this.props.onLogout} detail={safeDetail(this.state.error)} />;
    return this.props.children;
  }
}

const makeStyles = ({ ink, paper }) => StyleSheet.create({
  screen: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: paper, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 },
  mark: { width: 72, height: 72, borderRadius: 36, borderWidth: 1, borderColor: ink },
  title: { color: ink, fontSize: 28, lineHeight: 34, marginBottom: 8 },
  detail: { color: ink, fontSize: 13, lineHeight: 18, textAlign: 'center', opacity: 0.7, marginBottom: 4 },
  btn: { width: '100%', minHeight: 52, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: ink, backgroundColor: paper },
  ink: { backgroundColor: ink },
  text: { color: ink, fontSize: 17 },
  inkText: { color: paper, fontSize: 17 },
});
