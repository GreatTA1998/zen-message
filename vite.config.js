import { sveltekit } from '@sveltejs/kit/vite';

export default {
  plugins: [sveltekit()],

  // The digest cron route reuses expo/src (pure JS). deviceApi only tries `import('expo-crypto')` as a
  // fallback when Web Crypto is missing (never on Node 22), so leave it unresolved.
  build: { rollupOptions: { external: ['expo-crypto', /^firebase-admin(\/.*)?$/] } },
};
