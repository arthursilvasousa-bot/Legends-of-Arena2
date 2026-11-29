import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { clearRuntimeState, readRuntimeState } from './runtimeState';

export interface StopRuntimeResult {
  readonly ok: boolean;
  readonly code: string;
  readonly message: string;
}

function processCmdline(pid: number): string | null {
  try {
    const raw = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    return raw.replace(/\0/g, ' ');
  } catch {
    return null;
  }
}

export function verifyGameProcess(pid: number, runtimeRoot: string): boolean {
  if (!Number.isFinite(pid) || pid <= 1) return false;
  const cmd = processCmdline(pid);
  if (!cmd) return false;
  if (!cmd.includes('launcher.mjs')) return false;
  if (cmd.includes(runtimeRoot)) return true;
  return cmd.includes('legends-of-the-arena') || cmd.includes('Legends-of-the-Arena');
}

export function stopRunningRuntime(): StopRuntimeResult {
  const state = readRuntimeState();
  if (!state) {
    return { ok: false, code: 'NO_STATE', message: 'Nenhuma sessão do jogo registrada para encerrar.' };
  }

  if (!verifyGameProcess(state.pid, state.runtimeRoot)) {
    clearRuntimeState();
    try {
      if (existsLock(state.lockPath, state.pid)) unlinkLock(state.lockPath, state.pid);
    } catch {
      /* ignore */
    }
    return {
      ok: false,
      code: 'STALE_STATE',
      message: 'A sessão anterior já não está em execução (estado removido).',
    };
  }

  try {
    process.kill(state.pid, 'SIGTERM');
  } catch (err) {
    const code = err instanceof Error ? err.message : String(err);
    return { ok: false, code: 'SIGNAL_FAILED', message: `Não foi possível encerrar o jogo: ${code}` };
  }

  unlinkLock(state.lockPath, state.pid);
  clearRuntimeState();

  return { ok: true, code: 'STOPPED', message: 'Legends of the Arena encerrado.' };
}

function existsLock(lockPath: string, pid: number): boolean {
  try {
    const n = Number(readFileSync(lockPath, 'utf8').trim());
    return n === pid;
  } catch {
    return false;
  }
}

function unlinkLock(lockPath: string, pid: number): void {
  if (!existsSync(lockPath)) return;
  const n = Number(readFileSync(lockPath, 'utf8').trim());
  if (n === pid) unlinkSync(lockPath);
}

export async function runStopRuntimeCli(): Promise<void> {
  const result = stopRunningRuntime();
  if (result.ok) {
    console.log(result.message);
    process.exit(0);
  }
  console.error(result.message);
  process.exit(result.code === 'STALE_STATE' ? 0 : 1);
}