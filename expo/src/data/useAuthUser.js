import { useEffect, useState } from 'react';
import { exchangeFirebaseUser, onAuthStateChanged } from './auth.js';
import { firebaseAuth } from './firebase';
import { migrateLegacyAuth } from './migrateLegacyAuth';
import { isUid } from './schema.js';

/**
 * `{ uid, ready }` for the custom-token Zen session.
 * On native 1.0.3+, migrates any leftover JS AsyncStorage session before settling to signed-out.
 * A leftover Google web Firebase user is exchanged silently once auth is ready.
 */
export function useAuthUser({ auth = firebaseAuth(), exchange = exchangeFirebaseUser, migrate = migrateLegacyAuth } = {}) {
  const [state, setState] = useState({ uid: null, ready: false });
  useEffect(() => {
    if (!auth?.onAuthStateChanged) {
      setState({ uid: null, ready: true });
      return undefined;
    }
    let alive = true;
    let triedMigrate = false;
    const unsub = onAuthStateChanged(auth, async (user) => {
      try {
        if (!user && !triedMigrate) {
          triedMigrate = true;
          const res = await migrate({ auth });
          if (!alive) return;
          if (res?.status === 'migrated') {
            const migrated = auth.currentUser;
            const uid = migrated && !migrated.isAnonymous && isUid(migrated.uid) ? migrated.uid : null;
            if (uid) setState({ uid, ready: true });
            return;
          }
        }
        const next = user && !user.isAnonymous && !isUid(user.uid) ? await exchange(user, { auth }) : user;
        if (!alive) return;
        const uid = next && !next.isAnonymous && isUid(next.uid) ? next.uid : null;
        setState({ uid, ready: true });
      } catch {
        if (alive) setState({ uid: null, ready: true });
      }
    });
    return () => { alive = false; unsub?.(); };
  }, [auth, exchange, migrate]);
  return state;
}
