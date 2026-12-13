import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => {
  const plugins = [react()];
  if (command !== 'serve') return { plugins };

  const rootEnv = new URL('../../.env', import.meta.url);
  const env = existsSync(rootEnv) ? parseEnv(readFileSync(rootEnv, 'utf8')) : {};
  const backendPort = process.env.PORT || env.PORT || '3001';
  const backendHost = process.env.HOST || env.HOST || '127.0.0.1';
  const localHost = backendHost === '0.0.0.0' ? '127.0.0.1' : backendHost === '::' ? '::1' : backendHost;
  const authority = `${localHost.includes(':') ? `[${localHost}]` : localHost}:${backendPort}`;

  return {
    plugins,
    server: {
      host: '127.0.0.1',
      port: 5173,
      proxy: {
        '/api': { target: `http://${authority}`, changeOrigin: true },
        '/ws': { target: `ws://${authority}`, ws: true },
      },
    },
  };
});
