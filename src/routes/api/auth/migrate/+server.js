import { handleMigrate } from '$lib/migrateAuth.js';

/** POST { idToken } → { customToken, uid }. One-time JS AsyncStorage → RNFB Keychain migration. */
export const POST = ({ request }) => handleMigrate(request);
