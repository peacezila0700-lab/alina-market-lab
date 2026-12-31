import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function preventHtmlFallbackForAssets() {
  return {
    name: 'prevent-html-fallback-for-assets',
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = String(req.url || '');
        const pathname = rawUrl.split('?')[0];
        if (!pathname || pathname === '/' || pathname.startsWith('/@') || pathname.startsWith('/node_modules/')) {
          return next();
        }
        const isDataOrScript = /\.(?:json|csv|js|mjs|cjs|map)$/i.test(pathname)
          || pathname.startsWith('/api/')
          || pathname.startsWith('/data/')
          || pathname.startsWith('/briefs/');
        if (isDataOrScript) {
          const cleanRel = pathname.replace(/^\/+/, '');
          const rootCandidate = path.resolve(process.cwd(), cleanRel);
          const publicCandidate = path.resolve(process.cwd(), 'public', cleanRel);
          if (!fs.existsSync(rootCandidate) && !fs.existsSync(publicCandidate)) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end('Not Found');
            return;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [tailwindcss(), react(), preventHtmlFallbackForAssets()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    watch: {
      ignored: ['**/data/**', '**/api/**', '**/.playwright-cli/**'],
    },
  },
});
