import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  cpSync,
  writeFileSync,
  rmSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { startProductionRuntime } from './startProductionRuntime';

test('production runtime serves game and mobile bootstrap', async () => {
  const runtimeRoot = mkdtempSync(join(tmpdir(), 'loa-runtime-'));
  const dist = join(runtimeRoot, 'dist');
  const mobileStatic = join(runtimeRoot, 'mobile-static');
  mkdirSafe(dist);
  mkdirSafe(mobileStatic);
  writeFileSync(join(dist, 'index.html'), '<html><body>prod</body></html>');
  cpSync(
    join(process.cwd(), 'server/mobile/static'),
    mobileStatic,
    { recursive: true }
  );

  const handle = await startProductionRuntime({
    runtimeRoot,
    gamePort: 0,
    mobilePort: 0,
    mobileEnabled: true,
    mobileLan: false,
    instanceId: 'prod-int',
  });

  const page = await fetch(`http://127.0.0.1:${handle.gamePort}/`);
  assert.equal(page.status, 200);

  const bootstrap = await fetch(`http://127.0.0.1:${handle.gamePort}/__loa/mobile/bootstrap`, {
    headers: { Host: '127.0.0.1' },
  });
  assert.equal(bootstrap.status, 200);
  const b = (await bootstrap.json()) as { ok: boolean; bootstrapToken: string };
  assert.equal(b.ok, true);
  assert.ok(b.bootstrapToken.length > 10);

  const mobileHealth = await fetch(`http://127.0.0.1:${handle.mobilePort}/health`);
  assert.equal(mobileHealth.status, 200);

  await handle.stop();
  rmSync(runtimeRoot, { recursive: true, force: true });
});

test('runtime works without mobile', async () => {
  const runtimeRoot = mkdtempSync(join(tmpdir(), 'loa-runtime-'));
  const dist = join(runtimeRoot, 'dist');
  mkdirSafe(dist);
  writeFileSync(join(dist, 'index.html'), 'x');
  const handle = await startProductionRuntime({
    runtimeRoot,
    gamePort: 0,
    mobileEnabled: false,
    instanceId: 'no-mob',
  });
  const res = await fetch(`http://127.0.0.1:${handle.gamePort}/health`);
  assert.ok(res.ok);
  assert.equal(handle.mobilePort, null);
  await handle.stop();
  rmSync(runtimeRoot, { recursive: true, force: true });
});

test('dist bundle has no MOBILE_HOST_CREDENTIAL or admin secrets', () => {
  const distIndex = join(process.cwd(), 'dist/index.html');
  const assetsDir = join(process.cwd(), 'dist/assets');
  if (!existsSync(distIndex)) {
    return;
  }
  const index = readFileUtf8(distIndex);
  assert.ok(!index.includes('MOBILE_HOST_CREDENTIAL'));
  if (existsSync(assetsDir)) {
    for (const f of readdirSync(assetsDir)) {
      if (!f.endsWith('.js')) continue;
      const js = readFileUtf8(join(assetsDir, f));
      assert.ok(!js.includes('MOBILE_HOST_CREDENTIAL'), `leak in ${f}`);
    }
  }
});

test('bundled launcher does not depend on tsx or vite packages', () => {
  const launcher = join(process.cwd(), 'release/loa-runtime/launcher.mjs');
  if (!existsSync(launcher)) {
    return;
  }
  const text = readFileUtf8(launcher);
  assert.ok(!text.includes('from "tsx"'));
  assert.ok(!text.includes('from "vite"'));
});

function mkdirSafe(p: string): void {
  mkdirSync(p, { recursive: true });
}

function readFileUtf8(p: string): string {
  return readFileSync(p, 'utf8');
}

test('smoke external runtime directory', async (t) => {
  const bundled = join(process.cwd(), 'release/loa-runtime/launcher.mjs');
  if (!existsSync(bundled)) {
    t.skip('run npm run build:production first');
    return;
  }
  const external = mkdtempSync(join(tmpdir(), 'loa-smoke-'));
  cpSync(join(process.cwd(), 'release/loa-runtime'), external, { recursive: true });

  const child = spawn(process.execPath, ['launcher.mjs'], {
    cwd: external,
    env: {
      ...process.env,
      LOA_RUNTIME_ROOT: external,
      LOA_OPEN_BROWSER: '0',
      LOA_MOBILE_ENABLED: '1',
      LOA_GAME_PORT: '0',
      LOA_MOBILE_PORT: '0',
      LOA_RUNTIME_LOCK: join(external, '.loa-runtime.lock'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (d) => (stdout += String(d)));
  child.stderr?.on('data', (d) => (stderr += String(d)));

  const deadline = Date.now() + 25_000;
  let gamePort: number | null = null;
  let instanceId: string | null = null;
  while (Date.now() < deadline) {
    const m = stdout.match(/127\.0\.0\.1:(\d+)/);
    if (m) {
      const port = Number(m[1]);
      const res = await fetch(`http://127.0.0.1:${port}/health`).catch(() => null);
      if (res?.ok) {
        const body = (await res.json()) as { instanceId: string; service: string };
        if (body.service === 'legends-game') {
          gamePort = port;
          instanceId = body.instanceId;
          break;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  assert.ok(
    instanceId && gamePort,
    `smoke: failed to detect healthy game instance\nstdout=${stdout}\nstderr=${stderr}`
  );

  const bootstrap = await fetch(`http://127.0.0.1:${gamePort}/__loa/mobile/bootstrap`, {
    headers: { Host: '127.0.0.1' },
  });
  assert.equal(bootstrap.status, 200);

  try {
    child.kill('SIGTERM');
  } catch {
    /* process may already exit */
  }
  await new Promise((r) => setTimeout(r, 500));
  try {
    child.kill('SIGKILL');
  } catch {
    /* ignore */
  }

  rmSync(external, { recursive: true, force: true });
});