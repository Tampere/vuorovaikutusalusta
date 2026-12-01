import react from '@vitejs/plugin-react';
import 'dotenv/config';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { defineConfig, Plugin } from 'vite';
import tsconfigPaths from 'vite-tsconfig-paths';

const proxyAddress = process.env.API_URL ?? 'http://server:3000';

const isAdminRoute = (url: string) => url!.startsWith('/admin');
const isIndexRoute = (url: string) =>
  !url.startsWith('/api') &&
  !url.startsWith('/login') &&
  !url.startsWith('/.auth') &&
  !url.startsWith('/logout') &&
  !url.startsWith('/@') &&
  !url.includes('.');

/**
 * Self-hosts the Emojibase data used by the emoji picker (frimousse) at /emojibase,
 * so that it doesn't need to be fetched from a CDN (blocked by CSP connect-src).
 * Serves the files from node_modules in development and emits them into the build output.
 */
function selfHostedEmojibaseData(): Plugin {
  const urlPath = '/emojibase';
  const locales = ['fi', 'en'];
  const files = ['data.json', 'messages.json'];
  const readDataFile = (locale: string, file: string) =>
    readFileSync(
      resolve(__dirname, 'node_modules/emojibase-data', locale, file),
    );
  return {
    name: 'self-hosted-emojibase-data',
    configureServer(server) {
      server.middlewares.use(urlPath, (req, res, next) => {
        const [, locale, file] =
          req.url?.match(/^\/([a-z-]+)\/([a-z.]+)$/) ?? [];
        if (!locales.includes(locale) || !files.includes(file)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.end(readDataFile(locale, file));
      });
    },
    generateBundle() {
      for (const locale of locales) {
        for (const file of files) {
          this.emitFile({
            type: 'asset',
            fileName: `${urlPath.substring(1)}/${locale}/${file}`,
            source: readDataFile(locale, file),
          });
        }
      }
    },
  };
}

export default defineConfig({
  appType: 'mpa',
  plugins: [
    {
      name: 'rewrite-middleware',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url.endsWith('src/index.tsx')) {
            req.url = '/src/index.tsx';
            next();
            return;
          }

          if (isAdminRoute(req.url!)) {
            req.url = '/admin/';
          } else if (isIndexRoute(req.url!)) {
            req.url = `/frontproxy_${req.url.substring(1)}`;
          }
          next();
        });
      },
      configurePreviewServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url.endsWith('src/index.tsx')) {
            req.url = '/src/index.tsx';
            next();
            return;
          }

          if (isAdminRoute(req.url!)) {
            req.url = '/admin/';
          } else if (isIndexRoute(req.url!)) {
            req.url = `/frontproxy_${req.url.substring(1)}`;
          }
          next();
        });
      },
    },
    selfHostedEmojibaseData(),
    react(),
    tsconfigPaths(),
  ],
  define: { 'process.env': {} },
  optimizeDeps: { esbuildOptions: { define: { global: 'globalThis' } } },
  server: {
    watch: { usePolling: process.env.VITE_USE_POLLING === 'true' },
    host: '0.0.0.0',
    port: 8080,
    allowedHosts: ['server'],
    proxy: {
      '^/frontproxy_[a-z0-9]*': proxyAddress,
      '/api': proxyAddress,
      '/login': proxyAddress,
      '/.auth': proxyAddress,
      '/logout': proxyAddress,
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        admin: resolve(__dirname, 'admin/index.html'),
      },
      output: {
        chunkFileNames: 'chunks/[name]-[hash].js',
        entryFileNames: '[name]/entry-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
      },
    },
  },
});
