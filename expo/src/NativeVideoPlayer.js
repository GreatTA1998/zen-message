import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { createVideoPlayer, useVideoPlayer, VideoView } from 'expo-video';
import { claimAudioPlayback, formatAudioDuration, releaseAudioPlayback } from './audioPlayback';
import { tick } from './feedback';
import { bubblePress } from './chatTheme';

import { COMPONENT_COLORS } from './themeTokens.js';
const thumbnails = new Map();
const THUMBNAIL_CAP = 100;

function rememberThumbnail(key, uri) {
  thumbnails.delete(key);
  thumbnails.set(key, uri);
  if (thumbnails.size > THUMBNAIL_CAP) thumbnails.delete(thumbnails.keys().next().value);
}

function loadThumbnail(uri, key) {
  if (thumbnails.has(key)) return Promise.resolve(thumbnails.get(key));
  return new Promise((resolve) => {
    let player = null, sub = null, timer = null, done = false, generating = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { sub?.remove(); } catch { /* already released */ }
      try { player?.release(); } catch { /* already released */ }
      if (result) rememberThumbnail(key, result);
      resolve(result);
    };
    const generate = async () => {
      if (generating || done) return;
      generating = true;
      try {
        const [frame] = await player.generateThumbnailsAsync(0, { maxWidth: 600 });
        const image = await ImageManipulator.manipulate(frame).renderAsync();
        const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
        finish(saved.uri);
      } catch { finish(null); }
    };
    try {
      timer = setTimeout(() => finish(null), 15000);
      player = createVideoPlayer(uri);
      sub = player.addListener('statusChange', ({ status }) => {
        if (status === 'readyToPlay') generate();
        else if (status === 'error') finish(null);
      });
      if (player.status === 'readyToPlay') generate();
      else if (player.status === 'error') finish(null);
    } catch { finish(null); }
  });
}

const pending = new Map();
function thumbnailFor(uri, key) {
  if (!pending.has(key)) {
    const p = loadThumbnail(uri, key).finally(() => pending.delete(key));
    pending.set(key, p);
  }
  return pending.get(key);
}

function PlayingVideo({ id, uri, file, onEnd, onError }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = false; });
  useEffect(() => {
    const pause = () => { try { player.pause(); } catch { /* released */ } };
    claimAudioPlayback(id, pause);
    const end = player.addListener('playToEnd', onEnd);
    const status = player.addListener('statusChange', ({ status }) => { if (status === 'error') onError(); });
    try { player.play(); } catch { onError(); }
    return () => {
      end.remove();
      status.remove();
      pause();
      releaseAudioPlayback(id);
    };
  }, [id, player]); // eslint-disable-line react-hooks/exhaustive-deps
  return <VideoView player={player} style={styles.fill} contentFit="contain" nativeControls fullscreenOptions={{ enable: true }} />;
}

/** Native inline video for binaries containing expo-video. Loaded lazily behind canPlayVideoInline(). */
export default function NativeVideoPlayer({ id, uri, file, style, onLongPress, renderLoading }) {
  const ref = useRef(null);
  const key = file?.ref || uri;
  const [thumb, setThumb] = useState(() => thumbnails.get(key) || null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);
  const holdOpenedAt = useRef(0);

  useEffect(() => {
    if (!uri) return undefined;
    let alive = true;
    thumbnailFor(uri, key).then((t) => { if (alive && t) setThumb(t); }).catch(() => {});
    return () => { alive = false; };
  }, [uri, key]);

  const hold = () => {
    if (!onLongPress) return;
    holdOpenedAt.current = Date.now();
    tick('Medium');
    ref.current?.measureInWindow?.((x, y, width, height) => onLongPress({ x, y, width, height }));
  };
  const play = () => {
    if (!uri || Date.now() - holdOpenedAt.current < 650) return;
    setError(false);
    if (error && renderLoading) { renderLoading(); return; }
    setPlaying(true);
  };
  const duration = formatAudioDuration(file?.duration);

  return (
    <View ref={ref} testID="video-bubble" style={style}>
      {playing ? (
        <PlayingVideo id={id} uri={uri} file={file} onEnd={() => setPlaying(false)} onError={() => { setPlaying(false); setError(true); }} />
      ) : (
        <Pressable testID="video-play" style={styles.fill} onPress={play} {...bubblePress}
          onLongPress={onLongPress ? hold : undefined} accessibilityRole="button"
          accessibilityLabel={'Play ' + (file?.name || 'video')}>
          {thumb ? <Image testID="video-thumbnail" source={{ uri: thumb }} resizeMode="cover" style={styles.fill} /> : null}
          <View pointerEvents="none" style={styles.center}>
            {uri ? (
              <View style={styles.play}><Feather name="play" size={24} color={COMPONENT_COLORS.white} style={styles.nudge} /></View>
            ) : <ActivityIndicator color={COMPONENT_COLORS.white} />}
          </View>
          {duration || error ? (
            <Text pointerEvents="none" style={styles.duration}>{error ? 'Could not play · Tap to open' : duration}</Text>
          ) : null}
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  nudge: { marginLeft: 3 },
  duration: { position: 'absolute', right: 10, bottom: 10, backgroundColor: 'rgba(0,0,0,0.55)', color: COMPONENT_COLORS.white, fontSize: 12, lineHeight: 16, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
});
