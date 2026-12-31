/** Web and Node stay on the Firebase JS SDK — no legacy AsyncStorage migration needed. */
export const migrateLegacyAuth = () => Promise.resolve({ status: 'noop' });
