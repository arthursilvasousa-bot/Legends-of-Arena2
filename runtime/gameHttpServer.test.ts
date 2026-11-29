import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createGameHttpServer, listenGameHttpServer } from './gameHttpServer';

test('serves index and blocks path traversal', async () => {
  const root = mkdtempSync(join(tmpdir(), 'loa-dist-'));
  writeFileSync(join(root, 'index.html'), '<!doctype html><html><body>ok</body></html>');
  writeFileSync(join(dirname(root), 'outside-loa.txt'), 'nope');

  const handle = createGameHttpServer({
    distRoot: root,
    port: 0,
    mobileLoopbackPort: null,
    instanceId: 'test-instance',
  });
  const port = await listenGameHttpServer(handle, '127.0.0.1', 0);

  const ok = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /ok/);

  const health = await fetch(`http://127.0.0.1:${port}/health`);
  const h = (await health.json()) as { instanceId: string };
  assert.equal(h.instanceId, 'test-instance');

  const trav = await fetch(`http://127.0.0.1:${port}/..%2foutside-loa.txt`);
  assert.equal(trav.status, 404);

  const bootstrap = await fetch(`http://127.0.0.1:${port}/__loa/mobile/bootstrap`, {
    headers: { Host: '127.0.0.1' },
  });
  assert.equal(bootstrap.status, 503);

  await handle.stop();
});

test('health identifies instance', async () => {
  const root = mkdtempSync(join(tmpdir(), 'loa-dist-'));
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'index.html'), 'x');
  const id = 'abc-123';
  const handle = createGameHttpServer({ distRoot: root, port: 0, mobileLoopbackPort: null, instanceId: id });
  const port = await listenGameHttpServer(handle, '127.0.0.1', 0);
  const res = await fetch(`http://127.0.0.1:${port}/health`);
  const body = (await res.json()) as { instanceId: string; service: string };
  assert.equal(body.instanceId, id);
  assert.equal(body.service, 'legends-game');
  await handle.stop();
});

test('serves MIME types and SPA fallback', async () => {
  const root = mkdtempSync(join(tmpdir(), 'loa-dist-'));
  writeFileSync(join(root, 'index.html'), '<html></html>');
  writeFileSync(join(root, 'app.js'), 'console.log(1)');
  const handle = createGameHttpServer({
    distRoot: root,
    port: 0,
    mobileLoopbackPort: null,
    instanceId: 'mime',
  });
  const port = await listenGameHttpServer(handle, '127.0.0.1', 0);
  const js = await fetch(`http://127.0.0.1:${port}/app.js`);
  assert.equal(js.headers.get('content-type'), 'application/javascript; charset=utf-8');
  const spa = await fetch(`http://127.0.0.1:${port}/fight`);
  assert.equal(spa.status, 200);
  await handle.stop();
});

test('bootstrap rejects non-loopback Host header', async () => {
  const root = mkdtempSync(join(tmpdir(), 'loa-dist-'));
  writeFileSync(join(root, 'index.html'), 'x');
  const handle = createGameHttpServer({
    distRoot: root,
    port: 0,
    mobileLoopbackPort: 39999,
    instanceId: 'host-guard',
  });
  const port = await listenGameHttpServer(handle, '127.0.0.1', 0);
  const status = await new Promise<number>((resolveStatus, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/__loa/mobile/bootstrap',
        method: 'GET',
        headers: { Host: '192.168.1.5:3000' },
      },
      (res) => {
        res.resume();
        resolveStatus(res.statusCode ?? 0);
      }
    );
    req.on('error', reject);
    req.end();
  });
  assert.equal(status, 403);
  await handle.stop();
});