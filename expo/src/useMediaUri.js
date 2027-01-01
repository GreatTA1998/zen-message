import { useEffect, useState } from 'react';
import { mediaAuth } from './mediaAuth';
import { createStorageMedia, mediaUri as resolveMediaUri } from './mediaStorage';
import { isAnyMediaRef } from './mediaRef';
import { cacheMediaBytes, isDrawingRef, mediaCacheReady, peekMediaUri } from './mediaCache';

const storage = createStorageMedia({ auth: mediaAuth });
const mediaUri = (ref) => resolveMediaUri(ref, { url: (path) => storage.url(path) });

/** Original media for saving; cached bytes also allow offline saves. */
export async function resolveMediaUriForSave(ref) {
  if (!isAnyMediaRef(ref)) return typeof ref === 'string' ? ref : null;
  await mediaCacheReady();
  return peekMediaUri(ref) || mediaUri(ref);
}

/** Cached URI for frame 1: a data: URI or download URL saved locally, else null while loading. */
const initialUri = (ref) => (isAnyMediaRef(ref) ? peekMediaUri(ref) : ref);

/** Renderable URI for a message photo/drawing; `zen-media:` refs resolve locally first, then to a Storage download URL. */
export function useMediaUri(ref) {
  const [state, setState] = useState(() => ({ ref, uri: initialUri(ref) }));
  useEffect(() => {
    if (!isAnyMediaRef(ref)) { setState({ ref, uri: ref }); return undefined; }
    let alive = true, attempt = 0, timer = null;
    const show = (uri) => { if (alive && uri) setState({ ref, uri }); };
    setState((prev) => (prev.ref === ref && prev.uri ? prev : { ref, uri: peekMediaUri(ref) }));
    const load = async () => {
      await mediaCacheReady();
      if (!alive) return;
      const local = peekMediaUri(ref);
      if (local?.startsWith('data:')) { show(local); return; }
      if (local) {
        // Cached download URL: show it now; a drawing's bytes are saved once in the background for next time.
        show(local);
        if (isDrawingRef(ref)) cacheMediaBytes(ref, local);
        return;
      }
      try {
        const url = await mediaUri(ref);
        if (!alive) return;
        if (!url) { retry(); return; }
        show(url);
        if (isDrawingRef(ref)) cacheMediaBytes(ref, url);
      } catch { if (alive) retry(); }
    };
    const retry = () => { attempt += 1; if (attempt <= 5) timer = setTimeout(load, Math.min(30000, 1000 * 2 ** attempt)); };
    load();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [ref]);
  return state.ref === ref ? state.uri : initialUri(ref);
}
