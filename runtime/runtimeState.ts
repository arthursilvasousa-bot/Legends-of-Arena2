import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface RuntimeStateRecord {
  readonly pid: number;
  readonly instanceId: string;
  readonly runtimeRoot: string;
  readonly lockPath: string;
  readonly gamePort: number;
  readonly mobilePort: number | null;
  readonly startedAt: string;
}

function stateDir(): string {
  const xdg = process.env.XDG_DATA_HOME;
  const base = xdg && xdg.length > 0 ? xdg : join(homedir(), '.local', 'share');
  return join(base, 'legends-of-the-arena');
}

export function runtimeStatePath(): string {
  return join(stateDir(), 'runtime-state.json');
}

export function writeRuntimeState(state: RuntimeStateRecord): void {
  const dir = stateDir();
  mkdirSync(dir, { recursive: true });
  writeFileSync(runtimeStatePath(), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

export function readRuntimeState(): RuntimeStateRecord | null {
  const path = runtimeStatePath();
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as RuntimeStateRecord;
  } catch {
    return null;
  }
}

export function clearRuntimeState(): void {
  const path = runtimeStatePath();
  if (existsSync(path)) unlinkSync(path);
}