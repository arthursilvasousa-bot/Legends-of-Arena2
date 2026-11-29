import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { request as httpRequest } from 'node:http';
import { randomUUID } from 'node:crypto';
import { isLoopbackHttpHost, isLoopbackRemoteAddress } from '../server/mobile/loopback';

export interface GameHttpServerOptions {
  readonly distRoot: string;
  readonly host?: string;
  readonly port: number;
  readonly mobileLoopbackPort: number | null;
  readonly instanceId?: string;
}

export interface GameHttpServerHandle {
  readonly instanceId: string;
  readonly port: number;
  server: Server;
  stop(): Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

function mimeFor(filePath: string): string {
  return MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function resolveSafeFile(distRoot: string, urlPath: string): string | null {
  const decoded = decodeURIComponent(urlPath.split('?')[0] ?? '/');
  const rel = decoded === '/' ? '/index.html' : decoded;
  const abs = resolve(distRoot, '.' + normalize(rel));
  const root = resolve(distRoot);
  if (!abs.startsWith(root + '/') && abs !== root) return null;
  if (!existsSync(abs) || !statSync(abs).isFile()) return null;
  return abs;
}

async function proxyBootstrap(mobilePort: number): Promise<{ status: number; body: string }> {
  return new Promise((resolvePromise, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port: mobilePort,
        path: '/__admin/bootstrap',
        method: 'GET',
        headers: { Accept: 'application/json', Host: '127.0.0.1' },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolvePromise({ status: res.statusCode ?? 502, body: Buffer.concat(chunks).toString('utf8') });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

export function createGameHttpServer(options: GameHttpServerOptions): GameHttpServerHandle {
  const distRoot = resolve(options.distRoot);
  const instanceId = options.instanceId ?? randomUUID();
  const host = options.host ?? '127.0.0.1';

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = req.url?.split('?')[0] ?? '/';

    if (url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'legends-game',
          instanceId,
          mobileProxy: options.mobileLoopbackPort,
        })
      );
      return;
    }

    if (url === '/__loa/mobile/bootstrap' || url.startsWith('/__loa/mobile/')) {
      const remote = req.socket.remoteAddress;
      if (!isLoopbackRemoteAddress(remote) || !isLoopbackHttpHost(req.headers.host)) {
        res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, code: 'FORBIDDEN' }));
        return;
      }
      if (!options.mobileLoopbackPort) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, code: 'MOBILE_DISABLED' }));
        return;
      }
      void proxyBootstrap(options.mobileLoopbackPort)
        .then(({ status, body }) => {
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(body);
        })
        .catch(() => {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, code: 'MOBILE_UNAVAILABLE' }));
        });
      return;
    }

    let file = resolveSafeFile(distRoot, url);
    if (!file && !extname(url)) {
      file = resolveSafeFile(distRoot, '/index.html');
    }
    if (!file) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mimeFor(file) });
    createReadStream(file).pipe(res);
  });

  return {
    instanceId,
    port: options.port,
    server,
    stop() {
      return new Promise((resolveStop, reject) => {
        server.close((err) => (err ? reject(err) : resolveStop()));
      });
    },
  };
}

export function listenGameHttpServer(
  handle: GameHttpServerHandle,
  host: string,
  port: number
): Promise<number> {
  return new Promise((resolveListen, reject) => {
    handle.server.once('error', reject);
    handle.server.listen(port, host, () => {
      const addr = handle.server.address();
      const bound = typeof addr === 'object' && addr ? addr.port : port;
      resolveListen(bound);
    });
  });
}