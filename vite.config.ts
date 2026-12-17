import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Supabase-Zugangsdaten werden unter mehreren Namen akzeptiert, damit sowohl eigene
// Vercel-Variablen (VITE_*) als auch die Vercel-Supabase-Integration (NEXT_PUBLIC_*, SUPABASE_*) funktionieren.
function pick(env: Record<string, string>, names: string[]): string {
  for (const n of names) {
    const v = env[n];
    if (v && v.trim()) return v.trim();
  }
  return '';
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env } as Record<string, string>;
  const supabaseUrl = pick(env, ['VITE_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_URL']);
  const supabaseKey = pick(env, [
    'VITE_SUPABASE_ANON_KEY',
    'VITE_SUPABASE_PUBLISHABLE_KEY',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_ANON_KEY',
    'SUPABASE_PUBLISHABLE_KEY',
  ]);
  return {
    plugins: [react()],
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    define: {
      __SUPABASE_URL__: JSON.stringify(supabaseUrl),
      __SUPABASE_KEY__: JSON.stringify(supabaseKey),
      __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.1.0'),
    },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 2000,
      sourcemap: false,
    },
    server: { host: true },
  };
});
