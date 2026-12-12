import { useEffect, useRef, useState } from 'react';
import { Image, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { PHOTO_PAYLOAD_LIMIT, dataUrlPayloadLength } from './clipboardPhoto';
import { PHOTO_QUALITY, fitPhotoSize, setNativePhotoShrink } from './photoShrink';

/** Off-screen decode + resize. view-shot is already in the TestFlight binary; no new native module. */
export function PhotoShrinkHost() {
  const [job, setJob] = useState(null);
  const view = useRef(null);
  const pending = useRef(null);
  const queue = useRef([]);

  useEffect(() => {
    setNativePhotoShrink((uri, options = {}) => new Promise((resolve) => {
      queue.current.push({ uri, options, resolve });
      if (!pending.current) start();
    }));
    return () => setNativePhotoShrink(null);
  }, []);

  const start = () => {
    const next = queue.current.shift();
    if (!next) { pending.current = null; setJob(null); return; }
    pending.current = next;
    Image.getSize(next.uri, (width, height) => {
      setJob({ uri: next.uri, ...fitPhotoSize(width, height, next.options.maxEdge) });
    }, () => { next.resolve(null); start(); });
  };

  const finish = async () => {
    const current = pending.current;
    if (!current) return;
    pending.current = null;
    let quality = current.options.quality ?? PHOTO_QUALITY;
    let out = null;
    try {
      if (!view.current) throw new Error('photo_shrink_view');
      for (let i = 0; i < 5 && !out; i++) {
        const base64 = await captureRef(view, { format: 'jpg', quality, result: 'base64', useRenderInContext: true });
        const data = typeof base64 === 'string' && base64 ? `data:image/jpeg;base64,${base64}` : null;
        if (data && dataUrlPayloadLength(data) <= PHOTO_PAYLOAD_LIMIT) out = data;
        else quality = Math.max(0.18, quality * 0.72);
      }
    } catch (error) { if (__DEV__) console.warn('photo shrink', error?.message || error); out = null; }
    current.resolve(out);
    start();
  };

  if (!job) return null;
  return (
    <View ref={view} collapsable={false} pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, opacity: 0.01, width: job.width, height: job.height }}>
      <Image source={{ uri: job.uri }} style={{ width: job.width, height: job.height }} onLoad={finish} onError={() => { pending.current?.resolve(null); pending.current = null; start(); }} />
    </View>
  );
}
