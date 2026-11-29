import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function resolveBundledNodeBinary(installRoot: string): string {
  const unix = join(installRoot, 'node', 'bin', 'node');
  if (existsSync(unix)) return unix;
  return join(installRoot, 'node', 'node'); // fallback
}

export function resolveInstallRootFromScript(scriptPath: string): string {
  return join(scriptPath, '..', '..');
}