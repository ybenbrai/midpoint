import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

const { version } = JSON.parse(readFileSync(path('./package.json'), 'utf8')) as { version: string };

// The website's protection headers, used here too so the browser tests run under them. The tests bring their own server.
const headers = Object.fromEntries(readFileSync(path('./public/_headers'), 'utf8').split('\n').filter((l) => /^ +\S+: /.test(l)).map((l) => {
  const [name, ...value] = l.trim().split(': ');
  return [name!, value.join(': ').replace('connect-src', 'connect-src http://localhost:* ws://localhost:*')];
}));

export default defineConfig({
  preview: { headers },
  define: { __VERSION__: JSON.stringify(version) },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@engine': path('./supabase/functions/_shared/engine/index.ts'),
      '@': path('./src'),
    },
  },
  // Array.with / toSpliced are used in the engine, so target browsers that have them.
  build: {
    target: ['chrome110', 'safari16', 'firefox115'],
    // The admin page is for the website only. The store apps are built without it (npm run sync).
    rolldownOptions: { input: process.env.NO_ADMIN ? ['index.html'] : ['index.html', 'admin.html'] },
  },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 60_000 },
});
