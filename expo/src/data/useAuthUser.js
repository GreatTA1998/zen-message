import { useEffect, useState } from 'react';
import { exchangeFirebaseUser, onAuthStateChanged } from './auth.js';
import { firebaseAuth } from './firebase.js';
import { isUid } from './schema.js';

/**
 * `{ uid, ready }` for the custom-token Zen session.
 * A leftover Google web Firebase user is exchanged silently once auth is ready.
 */
export function useAuthUser({ auth = firebaseAuth(), exchange = exchangeFirebaseUser } = {}) {
  const [state, setState] = useState({ uid: null, ready: false });
  useEffect(() => {
    if (!auth?.onAuthStateChanged) {
      setState({ uid: null, ready: true });
      return undefined;
    }
    let alive = true;
    const unsub = onAuthStateChanged(auth, async (user) => {
      try {
        const next = user && !user.isAnonymous && !isUid(user.uid) ? await exchange(user, { auth }) : user;
        if (!alive) return;
        const uid = next && !next.isAnonymous && isUid(next.uid) ? next.uid : null;
        setState({ uid, ready: true });
      } catch {
        if (alive) setState({ uid: null, ready: true });
      }
    });
    return () => { alive = false; unsub?.(); };
  }, [auth, exchange]);
  return state;
}
