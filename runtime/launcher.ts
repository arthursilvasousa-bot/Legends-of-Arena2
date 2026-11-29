import { spawn } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeRuntimeState, clearRuntimeState } from './runtimeState';
import { startProductionRuntime, resolveRuntimeRoot } from './startProductionRuntime';

const lockPath = (): string => {
  const custom = process.env.LOA_RUNTIME_LOCK;
  return custom && custom.length > 0 ? custom : join(tmpdir(), 'legends-of-arena-runtime.lock');
};

function readLockPid(): number | null {
  const LOCK = lockPath();
  if (!existsSync(LOCK)) return null;
  try {
    const n = Number(readFileSync(LOCK, 'utf8').trim());
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function tryAcquireLock(): boolean {
  const pid = readLockPid();
  if (pid !== null && pid !== process.pid) {
    try {
      process.kill(pid, 0);
      console.error(`Outro Legends of the Arena já está em execução (PID ${pid}).`);
      return false;
    } catch {
      /* stale */
    }
  }
  writeFileSync(lockPath(), String(process.pid), 'utf8');
  return true;
}

function releaseLock(): void {
  const LOCK = lockPath();
  try {
    if (existsSync(LOCK) && readFileSync(LOCK, 'utf8').trim() === String(process.pid)) {
      unlinkSync(LOCK);
    }
  } catch {
    /* ignore */
  }
}

export function openSystemBrowser(url: string): void {
  const platform = process.platform;
  if (platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

export async function waitForHealth(port: number, instanceId: string, timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) {
        const body = (await res.json()) as { instanceId?: string };
        if (body.instanceId === instanceId) return;
      }
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Game server health check failed (wrong instance or timeout).');
}

export async function runProductionLauncher(): Promise<void> {
  if (!tryAcquireLock()) {
    process.exit(1);
  }

  const envRoot = process.env.LOA_RUNTIME_ROOT;
  const runtimeRoot = envRoot && envRoot.length > 0 ? envRoot : resolveRuntimeRoot(import.meta.url);

  const distIndex = join(runtimeRoot, 'dist', 'index.html');
  if (!existsSync(distIndex)) {
    console.error(`Runtime incompleto: faltando ${distIndex}. Execute npm run build:production.`);
    releaseLock();
    process.exit(1);
  }

  const mobileEnabled = process.env.LOA_MOBILE_ENABLED !== '0';
  const mobileLan =
    process.env.LOA_MOBILE_LAN === '1' ||
    (process.env.LOA_MOBILE_LAN !== '0' && process.env.LOA_PACKAGE_MOBILE_LAN === '1');
  const handle = await startProductionRuntime({
    runtimeRoot,
    mobileEnabled,
    mobileLan,
    openBrowser: false,
  });

  await waitForHealth(handle.gamePort, handle.instanceId);

  writeRuntimeState({
    pid: process.pid,
    instanceId: handle.instanceId,
    runtimeRoot,
    lockPath: lockPath(),
    gamePort: handle.gamePort,
    mobilePort: handle.mobilePort,
    startedAt: new Date().toISOString(),
  });

  console.log(`Legends of the Arena — ${handle.gameUrl}`);
  if (handle.mobilePort) {
    console.log(`Mobile host: http://127.0.0.1:${handle.mobilePort}/mobile/`);
  }

  const open = process.env.LOA_OPEN_BROWSER !== '0';
  if (open) {
    openSystemBrowser(handle.gameUrl);
  }

  const shutdown = async () => {
    releaseLock();
    clearRuntimeState();
    await handle.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
