import { useRef } from 'react';
import { Platform } from 'react-native';

/** Native pinch zoom for the iOS message list. Double-tapping while zoomed resets it. */
export function useThreadZoom(listRef, threadKey) {
  const ref = useRef({ key: threadKey, scale: 1 });
  if (ref.current.key !== threadKey) ref.current = { key: threadKey, scale: 1 };
  const z = ref.current;

  const recordZoom = ({ contentOffset, layoutMeasurement, zoomScale }) => {
    z.scale = zoomScale > 0 ? zoomScale : 1;
    z.x = contentOffset.x;
    z.y = contentOffset.y;
    z.width = layoutMeasurement.width;
    z.height = layoutMeasurement.height;
  };

  if (Platform.OS !== 'ios') return { zoomProps: null, recordZoom: null };

  const zoomProps = {
    minimumZoomScale: 1,
    maximumZoomScale: 3,
    bouncesZoom: true,
    onTouchStart: (e) => {
      const { touches, changedTouches } = e.nativeEvent;
      if (z.scale <= 1.01 || touches.length !== 1) {
        z.start = null;
        z.last = null;
        return;
      }
      const t = changedTouches[0];
      z.start = { x: t.pageX, y: t.pageY, time: Date.now() };
    },
    onTouchEnd: (e) => {
      const { changedTouches } = e.nativeEvent;
      const start = z.start;
      z.start = null;
      if (!start || z.scale <= 1.01) return;
      const t = changedTouches[0], now = Date.now();
      if (now - start.time > 300 || Math.hypot(t.pageX - start.x, t.pageY - start.y) > 10) {
        z.last = null;
        return;
      }
      const last = z.last;
      if (last && now - last.time < 350 && Math.hypot(t.pageX - last.x, t.pageY - last.y) < 30) {
        z.last = null;
        listRef.current?.getScrollResponder()?.scrollResponderZoomTo({
          x: 0,
          y: Math.max(0, (z.y + z.height / 2) / z.scale - z.height / 2),
          width: z.width,
          height: z.height,
          animated: true,
        });
      } else {
        z.last = { x: t.pageX, y: t.pageY, time: now };
      }
    },
    onTouchCancel: () => {
      z.start = null;
      z.last = null;
    },
  };
  return { zoomProps, recordZoom };
}
