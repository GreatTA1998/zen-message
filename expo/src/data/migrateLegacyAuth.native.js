import AsyncStorage from '@react-native-async-storage/async-storage';
import { firebaseConfig } from './config.js';
import { firebaseAuth, signInWithCustomToken } from './firebase';
import { hostPost } from './host.js';
import { isUid } from './schema.js';

export const LEGACY_AUTH_KEY = `firebase:authUser:${firebaseConfig.apiKey}:zen-auth`;
export const MIGRATE_TIMEOUT_MS = 12_000;

const PERMANENT_GOOGLE_ERRORS = new Set([
  'TOKEN_EXPIRED',
  'INVALID_REFRESH_TOKEN',
  'USER_DISABLED',
  'USER_NOT_FOUND',
  'INVALID_GRANT',
]);

// Babel `_interopDefault` may leave either the module or its `.default` here.
const defaultStorage = () => AsyncStorage?.default ?? AsyncStorage;

const googleErrorCode = (payload) => String(payload?.error?.message || '').split(':')[0].trim();

const isPermanentGoogleRejection = (status, code) =>
  (status === 400 || status === 401 || status === 403) && PERMANENT_GOOGLE_ERRORS.has(code);

/**
 * One-time zero-logout migration from Firebase JS SDK AsyncStorage session (1.0.2)
 * to @react-native-firebase/auth native Keychain session (1.0.3).
 *
 * Deletes the legacy AsyncStorage key ONLY after native sign-in succeeds OR after
 * Google / backend permanently rejects/revokes the token. Transient offline/5xx errors
 * keep the key intact so migration retries on the next boot.
 */
export async function runLegacyAuthMigration({
  auth = firebaseAuth(),
  storage = defaultStorage(),
  fetchImpl = (...a) => fetch(...a),
  hostPostImpl = hostPost,
  signInWithCustomTokenImpl = signInWithCustomToken,
  apiKey = firebaseConfig.apiKey,
  key = LEGACY_AUTH_KEY,
  timeoutMs = MIGRATE_TIMEOUT_MS,
} = {}) {
  if (!auth) return { status: 'no_auth' };
  if (auth.currentUser) return { status: 'already_signed_in' };
  let raw;
  try { raw = await storage.getItem(key); } catch { return { status: 'deferred', code: 'storage_read_failed' }; }
  if (!raw) return { status: 'no_legacy_session' };

  let parsed;
  try { parsed = JSON.parse(raw); } catch { return { status: 'invalid_legacy_session' }; }
  const refreshToken = parsed?.stsTokenManager?.refreshToken;
  if (!parsed?.uid || !isUid(parsed.uid) || typeof refreshToken !== 'string' || !refreshToken) {
    return { status: 'invalid_legacy_session' };
  }

  // Step 1: Exchange legacy refresh token for a fresh Firebase ID token (no firebase/auth JS SDK needed).
  let tokenRes;
  let tokenPayload = {};
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ac && timeoutMs > 0 ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    tokenRes = await fetchImpl(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
      signal: ac?.signal,
    });
    tokenPayload = await tokenRes.json().catch(() => ({}));
  } catch (error) {
    const aborted = error?.name === 'AbortError' || error?.code === 20;
    return { status: 'deferred', code: aborted ? 'token_exchange_timeout' : 'token_exchange_unreachable' };
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!tokenRes.ok) {
    const code = googleErrorCode(tokenPayload) || `http_${tokenRes.status}`;
    if (isPermanentGoogleRejection(tokenRes.status, code)) {
      await storage.removeItem(key).catch(() => {});
      return { status: 'revoked', code };
    }
    return { status: 'deferred', code };
  }

  const idToken = tokenPayload?.id_token;
  if (typeof idToken !== 'string' || !idToken) return { status: 'deferred', code: 'id_token_missing' };

  // Step 2: Trade the verified ID token for a Firebase custom token via the Zen Message backend.
  let migratePayload;
  try {
    migratePayload = await hostPostImpl('/api/auth/migrate', { idToken }, undefined, { timeoutMs });
  } catch (error) {
    if (error?.status === 401 || error?.status === 403) {
      await storage.removeItem(key).catch(() => {});
      return { status: 'revoked', code: error?.code || `http_${error.status}` };
    }
    return { status: 'deferred', code: error?.code || 'migrate_failed' };
  }

  const customToken = migratePayload?.customToken;
  if (typeof customToken !== 'string' || !customToken) return { status: 'deferred', code: 'custom_token_missing' };

  // Do not clobber a session if the user signed in manually while the exchange was in flight.
  if (auth.currentUser) return { status: 'already_signed_in' };

  // Step 3: Sign into native @react-native-firebase/auth (persists in Keychain).
  try {
    await signInWithCustomTokenImpl(auth, customToken);
  } catch (error) {
    return { status: 'deferred', code: error?.code || 'native_sign_in_failed' };
  }

  await storage.removeItem(key).catch(() => {});
  return { status: 'migrated', uid: parsed.uid };
}

let inFlight = null;
export function migrateLegacyAuth(options) {
  if (!inFlight) {
    inFlight = runLegacyAuthMigration(options).finally(() => { inFlight = null; });
  }
  return inFlight;
}
