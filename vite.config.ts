import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import net from 'net';
import path from 'path';
import type {Plugin} from 'vite';
import {defineConfig} from 'vite';
import {allowViteMobileAdminProxy} from './server/mobile/viteAdminProxyGuard.ts';

function isLocalPortReachable(port: number, timeoutMs = 150): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({host: '127.0.0.1', port});
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function loaMobileAdminLoopbackOnly(): Plugin {
  return {
    name: 'loa-mobile-admin-loopback-only',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathOnly = req.url?.split('?')[0] ?? '';
        if (!pathOnly.startsWith('/__loa/mobile')) {
          next();
          return;
        }
        if (!allowViteMobileAdminProxy(req.socket?.remoteAddress)) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(
            JSON.stringify({
              ok: false,
              code: 'FORBIDDEN',
              message: 'Admin bootstrap only from loopback',
            })
          );
          return;
        }
        const mobilePort = Number(process.env.LOA_MOBILE_PORT ?? '3001') || 3001;
        void isLocalPortReachable(mobilePort).then((reachable) => {
          if (reachable) {
            next();
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(
            JSON.stringify({
              ok: false,
              code: 'MOBILE_HOST_UNAVAILABLE',
              message: 'Mobile host server is not running',
            })
          );
        });
      });
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      loaMobileAdminLoopbackOnly(),
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      proxy: {
        '/__loa/mobile': {
          target: `http://127.0.0.1:${process.env.LOA_MOBILE_PORT ?? '3001'}`,
          changeOrigin: true,
          rewrite: (p: string) => p.replace(/^\/__loa\/mobile/, '/__admin'),
        },
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
