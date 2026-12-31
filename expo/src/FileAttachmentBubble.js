import { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { bubbleColors } from './messageBubble';
import { Redact, tap, useTheme, web } from './chatTheme';
import { useMediaUri } from './useMediaUri';
import { formatBytes, storedAttachmentKind } from './attachments';
import { formatAudioDuration } from './audioPlayback';
import { canPlayVideoInline, nativeVideoPlayer, openAttachment } from './openAttachment';

const EXT_LABEL = (name) => { const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || '')); return m ? m[1].toUpperCase() : ''; };

/** Video attachment: inline player on web; elsewhere a thumbnail-style card with a play button that opens Quick Look / the system viewer. */
function WebVideoBubble({ file, incoming, flat, onLongPress }) {
  const ref = useRef(null);
  const timer = useRef(null);
  const uri = useMediaUri(file?.ref || file?.uri || null);
  const { styles } = useTheme(makeStyles);
  const cancel = () => { clearTimeout(timer.current); timer.current = null; };
  const openMenu = () => {
    cancel();
    if (!onLongPress || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    onLongPress({ x: r.left, y: r.top, width: r.width, height: r.height });
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <View ref={ref} testID="video-bubble" style={[styles.video, incoming && !flat && styles.bubbleIn, flat && styles.bubbleFlat, !incoming && !flat && styles.videoOut]}>
      <div
        style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        onContextMenu={onLongPress ? (e) => { e.preventDefault(); openMenu(); } : undefined}
        onTouchStart={onLongPress ? (e) => {
          cancel();
          if (e.touches.length === 1) timer.current = setTimeout(openMenu, 500);
        } : undefined}
        onTouchMove={cancel}
        onTouchEnd={cancel}
        onTouchCancel={cancel}
      >
        {uri ? <video src={uri} controls playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover', backgroundColor: '#000', borderRadius: 16 }} /> : <ActivityIndicator style={styles.mediaImage} color="#fff" />}
      </div>
    </View>
  );
}

export function VideoBubble({ id, file, incoming, flat, onLongPress }) {
  const uri = useMediaUri(file?.ref || file?.uri || null);
  const { styles } = useTheme(makeStyles);
  const redact = useContext(Redact);
  if (canPlayVideoInline() && !redact) {
    if (Platform.OS !== 'web') {
      const NativeVideoPlayer = nativeVideoPlayer();
      if (!NativeVideoPlayer) return <FileCard id={id} file={file} incoming={incoming} flat={flat} onLongPress={onLongPress} video />;
      return <NativeVideoPlayer id={id} uri={uri} file={file} onLongPress={onLongPress}
        style={[styles.video, incoming && !flat && styles.bubbleIn, flat && styles.bubbleFlat]}
        renderLoading={uri ? () => openAttachment(uri, file) : null} />;
    }
    return <WebVideoBubble file={file} incoming={incoming} flat={flat} onLongPress={onLongPress} />;
  }
  return <FileCard id={id} file={file} incoming={incoming} flat={flat} onLongPress={onLongPress} video />;
}

/** Clean file card: icon, filename, size. Tap to open or preview. */
export function FileCard({ id, file, incoming, flat, onLongPress, video = false }) {
  const ref = useRef(null);
  const uri = useMediaUri(file?.ref || file?.uri || null);
  const { ink, quiet, mode, styles } = useTheme(makeStyles);
  const { fill, text } = bubbleColors(incoming, mode);
  const redact = useContext(Redact);
  const [busy, setBusy] = useState(false);
  const fg = text || ink;
  const sub = text ? (mode === 'dark' ? 'rgba(15,23,42,0.68)' : 'rgba(255,255,255,0.74)') : quiet;
  const tile = text ? (mode === 'dark' ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.18)') : (mode === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)');
  const name = redact ? '••••' : (file?.name || (video ? 'Video' : 'File'));
  const detail = [video ? (formatAudioDuration(file?.duration) || 'Video') : EXT_LABEL(file?.name), formatBytes(file?.size), video && !web ? 'Tap to open' : ''].filter(Boolean).join(' · ');

  const open = async () => {
    if (!uri || busy || redact) return;
    setBusy(true);
    try { await openAttachment(uri, file); } finally { setBusy(false); }
  };
  const hold = () => {
    if (!onLongPress) return;
    if (ref.current?.measureInWindow) ref.current.measureInWindow((x, y, width, height) => onLongPress({ x, y, width, height }));
    else if (web && ref.current?.getBoundingClientRect) { const r = ref.current.getBoundingClientRect(); onLongPress({ x: r.left, y: r.top, width: r.width, height: r.height }); }
  };
  const webCtx = web && onLongPress ? { onContextMenu: (e) => { e.preventDefault(); hold(); } } : undefined;
  return (
    <Pressable
      ref={ref}
      testID={video ? 'video-bubble' : 'file-bubble'}
      delayLongPress={320}
      onPress={open}
      onLongPress={onLongPress ? hold : undefined}
      accessibilityRole="button"
      accessibilityLabel={(video ? 'Play ' : 'Open ') + name}
      style={tap(styles.card, { backgroundColor: fill }, incoming && !flat && styles.bubbleIn, flat && styles.bubbleFlat)}
      {...webCtx}
    >
      <View style={[styles.icon, { backgroundColor: tile }]}>
        {!uri || busy ? <ActivityIndicator size="small" color={fg} /> : <Feather name={video ? 'play' : 'file'} size={18} color={fg} style={video ? { marginLeft: 2 } : null} />}
      </View>
      <View style={styles.meta}>
        <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.name, { color: fg }]}>{name}</Text>
        {detail ? <Text numberOfLines={1} style={[styles.detail, { color: sub }]}>{detail}</Text> : null}
      </View>
    </Pressable>
  );
}

export function FileAttachmentBubble(props) {
  return storedAttachmentKind(props.file) === 'video' ? <VideoBubble {...props} /> : <FileCard {...props} />;
}

const makeStyles = () => StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 210, maxWidth: 280, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 4, alignSelf: 'flex-end', ...(web && { backdropFilter: 'blur(14px)' }) },
  bubbleIn: { alignSelf: 'flex-start', marginTop: 10, marginBottom: 0 },
  bubbleFlat: { alignSelf: 'flex-start', marginTop: 0, marginBottom: 0 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  meta: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 14, lineHeight: 18, fontWeight: '500' },
  detail: { fontSize: 11, lineHeight: 14 },
  video: { width: 240, maxWidth: '100%', aspectRatio: 4 / 3, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000', marginBottom: 4, alignSelf: 'flex-end' },
  videoOut: { alignSelf: 'flex-end' },
  mediaImage: { width: '100%', height: '100%' },
});
