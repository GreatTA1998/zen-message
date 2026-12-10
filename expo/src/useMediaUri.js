import { useEffect, useState } from 'react';
import { mediaAuth } from './mediaAuth';
import { createStorageMedia, mediaUri as resolveMediaUri } from './mediaStorage';
import { isMediaRef } from './mediaRef';

const storage = createStorageMedia({ auth: mediaAuth });
const mediaUri = (ref) => resolveMediaUri(ref, { url: (path) => storage.url(path) });

/** Renderable URI for a message photo/drawing; `zen-media:` refs resolve to a Storage download URL (null while loading). */
export function useMediaUri(ref) {
  const [state, setState] = useState(() => ({ ref, uri: isMediaRef(ref) ? null : ref }));
  useEffect(() => {
    if (!isMediaRef(ref)) { setState({ ref, uri: ref }); return undefined; }
    let alive = true, attempt = 0, timer = null;
    setState((prev) => (prev.ref === ref ? prev : { ref, uri: null }));
    const load = () => mediaUri(ref).then((uri) => { if (alive && uri) setState({ ref, uri }); else if (alive) retry(); }, () => { if (alive) retry(); });
    const retry = () => { attempt += 1; if (attempt <= 5) timer = setTimeout(load, Math.min(30000, 1000 * 2 ** attempt)); };
    load();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [ref]);
  return state.ref === ref ? state.uri : (isMediaRef(ref) ? null : ref);
}
