import { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { bubbleColors } from './messageBubble';
import { Redact, tap, useTheme, web } from './chatTheme';
import { useMediaUri } from './useMediaUri';
import { claimAudioPlayback, formatAudioDuration, releaseAudioPlayback } from './audioPlayback';

function NativeAudioController({ id, uri, onState, onStop }) {
  const player = useAudioPlayer(uri, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const started = useRef(false);

  useEffect(() => {
    const pause = () => {
      try { player.pause(); } catch { /* ignore */ }
      onStop?.();
    };
    claimAudioPlayback(id, pause);
    return () => {
      try { player.pause(); } catch { /* ignore */ }
      releaseAudioPlayback(id);
    };
  }, [id, player, onStop]);

  useEffect(() => {
    if (!started.current && status.isLoaded) {
      started.current = true;
      try { player.play(); } catch { /* ignore */ }
    }
  }, [status.isLoaded, player]);

  useEffect(() => {
    const duration = Number(status.duration) > 0 ? status.duration : 0;
    const currentTime = Number(status.currentTime) > 0 ? status.currentTime : 0;
    onState({ playing: Boolean(status.playing), loading: !status.isLoaded, currentTime, duration });
    if (status.didJustFinish) {
      try { player.seekTo(0); } catch { /* ignore */ }
      releaseAudioPlayback(id);
      onStop?.();
    }
  }, [status.playing, status.isLoaded, status.currentTime, status.duration, status.didJustFinish, id, player, onState, onStop]);

  return null;
}

function WebAudioController({ id, uri, onState, onStop }) {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.Audio !== 'function') {
      onStop?.();
      return undefined;
    }
    const audio = new window.Audio(uri);
    const pause = () => {
      try { audio.pause(); } catch { /* ignore */ }
      onStop?.();
    };
    claimAudioPlayback(id, pause);
    const sync = () => onState({
      playing: !audio.paused && !audio.ended,
      loading: audio.readyState < 2,
      currentTime: Number(audio.currentTime) || 0,
      duration: Number.isFinite(audio.duration) ? audio.duration : 0,
    });
    const onEnded = () => {
      audio.currentTime = 0;
      releaseAudioPlayback(id);
      onState({ playing: false, loading: false, currentTime: 0, duration: Number.isFinite(audio.duration) ? audio.duration : 0 });
      onStop?.();
    };
    audio.addEventListener('timeupdate', sync);
    audio.addEventListener('loadedmetadata', sync);
    audio.addEventListener('playing', sync);
    audio.addEventListener('pause', sync);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onStop);
    onState({ playing: false, loading: true, currentTime: 0, duration: 0 });
    audio.play().catch(() => onStop?.());
    return () => {
      audio.removeEventListener('timeupdate', sync);
      audio.removeEventListener('loadedmetadata', sync);
      audio.removeEventListener('playing', sync);
      audio.removeEventListener('pause', sync);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onStop);
      try { audio.pause(); } catch { /* ignore */ }
      releaseAudioPlayback(id);
    };
  }, [id, uri, onState, onStop]);

  return null;
}

/** Compact audio file attachment bubble: play/pause button, filename, progress bar, and duration. */
export function AudioFileBubble({ id, file, incoming, flat, onLongPress }) {
  const ref = useRef(null);
  const uri = useMediaUri(file?.ref || file?.uri || null);
  const { ink, quiet, mode, styles } = useTheme(makeStyles);
  const { fill, text } = bubbleColors(incoming, mode);
  const redact = useContext(Redact);
  const [active, setActive] = useState(false);
  const [playback, setPlayback] = useState({ playing: false, loading: false, currentTime: 0, duration: 0 });

  const fg = text || ink;
  const sub = text ? (mode === 'dark' ? 'rgba(15,23,42,0.68)' : 'rgba(255,255,255,0.74)') : quiet;
  const trackBg = text ? (mode === 'dark' ? 'rgba(15,23,42,0.18)' : 'rgba(255,255,255,0.24)') : (mode === 'dark' ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.14)');
  const totalSec = playback.duration || file?.duration || 0;
  const progress = totalSec > 0 ? Math.min(1, Math.max(0, playback.currentTime / totalSec)) : 0;
  const timeLabel = active && playback.currentTime > 0
    ? formatAudioDuration(playback.currentTime) + (totalSec > 0 ? ' / ' + formatAudioDuration(totalSec) : '')
    : formatAudioDuration(totalSec) || 'Audio';
  const nameLabel = redact ? '••••.m4a' : (file?.name || 'Audio file');

  const togglePlay = () => {
    if (!uri) return;
    setActive((cur) => {
      if (cur) {
        releaseAudioPlayback(id);
        setPlayback((p) => ({ ...p, playing: false, loading: false }));
        return false;
      }
      return true;
    });
  };

  const handleStop = () => {
    setActive(false);
    setPlayback((p) => ({ ...p, playing: false, loading: false }));
  };

  const handleLongPress = () => {
    if (!onLongPress) return;
    if (ref.current?.measureInWindow) {
      ref.current.measureInWindow((x, y, width, height) => onLongPress({ x, y, width, height }));
    } else if (web && ref.current?.getBoundingClientRect) {
      const r = ref.current.getBoundingClientRect();
      onLongPress({ x: r.left, y: r.top, width: r.width, height: r.height });
    }
  };

  const webCtx = web && onLongPress ? {
    onContextMenu: (e) => {
      e.preventDefault();
      handleLongPress();
    },
  } : undefined;

  return (
    <Pressable
      ref={ref}
      testID="audio-file-bubble"
      delayLongPress={320}
      onPress={togglePlay}
      onLongPress={onLongPress ? handleLongPress : undefined}
      accessibilityRole="button"
      accessibilityLabel={(playback.playing ? 'Pause ' : 'Play ') + nameLabel}
      style={tap(
        styles.bubble,
        { backgroundColor: fill },
        incoming && !flat && styles.bubbleIn,
        flat && styles.bubbleFlat,
      )}
      {...webCtx}
    >
      {active && uri ? (
        Platform.OS === 'web'
          ? <WebAudioController id={id} uri={uri} onState={setPlayback} onStop={handleStop} />
          : <NativeAudioController id={id} uri={uri} onState={setPlayback} onStop={handleStop} />
      ) : null}
      <View style={[styles.playBtn, { backgroundColor: trackBg }]}>
        {(!uri || (active && playback.loading)) ? (
          <ActivityIndicator size="small" color={fg} />
        ) : (
          <Feather name={active && playback.playing ? 'pause' : 'play'} size={16} color={fg} style={active && playback.playing ? null : styles.playIconNudge} />
        )}
      </View>
      <View style={styles.meta}>
        <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.name, { color: fg }]}>{nameLabel}</Text>
        <View style={styles.barRow}>
          <View style={[styles.track, { backgroundColor: trackBg }]}>
            <View style={[styles.fill, { backgroundColor: fg, width: `${Math.round(progress * 100)}%` }]} />
          </View>
          <Text style={[styles.time, { color: sub }]}>{timeLabel}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const makeStyles = () => StyleSheet.create({
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 210,
    maxWidth: 280,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 4,
    alignSelf: 'flex-end',
    ...(web && { backdropFilter: 'blur(14px)' }),
  },
  bubbleIn: { alignSelf: 'flex-start', marginTop: 10, marginBottom: 0 },
  bubbleFlat: { alignSelf: 'flex-start', marginTop: 0, marginBottom: 0 },
  playBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  playIconNudge: { marginLeft: 2 },
  meta: { flex: 1, minWidth: 0, gap: 5 },
  name: { fontSize: 14, lineHeight: 18, fontWeight: '500' },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 2 },
  time: { fontSize: 11, lineHeight: 14, fontVariant: ['tabular-nums'] },
});
