import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  const url = env.VITE_SUPABASE_URL?.trim();
  if ((key && !key.startsWith('sb_publishable_')) || Object.entries(env).some(([name, value]) =>
    /^(sb_secret_|AIza[\w-]{20,})/.test(value.trim()) || (value.trim() && /^(VITE_SUPABASE_(SECRET|SERVICE_ROLE)|VITE_(GEMINI|GOOGLE|OPENWEATHER).*KEY)/.test(name)),
  )) {
    throw new Error('Vite environment variables may contain only public configuration. Keep private keys on the server.');
  }
  if (Boolean(url) !== Boolean(key)) throw new Error('Set both public Supabase settings or leave both empty for the offline demo.');
  if (url) {
    const address = new URL(url);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname);
    if (!(address.protocol === 'https:' || local && address.protocol === 'http:') || address.username || address.password
      || address.search || address.hash || address.pathname !== '/') {
      throw new Error('Use a project origin with no credentials, path, query or fragment for VITE_SUPABASE_URL.');
    }
  }
  return {
    plugins: [react(), tailwindcss()],
    envPrefix: [],
    define: {
      'import.meta.env.VITE_APP_NAME': JSON.stringify(env.VITE_APP_NAME ?? ''),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url ?? ''),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(key ?? ''),
    },
    server: {
      proxy: { '/api/weather': process.env.WEATHER_PROXY_TARGET || 'http://127.0.0.1:8788' },
    },
    css: {
      // Keep the parent project's PostCSS config isolated.
      postcss: { plugins: [] },
    },
  };
});
