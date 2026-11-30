export type HealthColorTier = 'green' | 'yellow' | 'red';

export const ROUND_INITIAL_SECONDS = 99;

export function formatMatchTimer(secondsLeft: number): string {
  const safeSeconds = Number.isFinite(secondsLeft) ? Math.max(0, Math.ceil(secondsLeft)) : 0;
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getHealthFillPercent(hp: number, maxHp: number): number {
  if (!Number.isFinite(maxHp) || maxHp <= 0 || !Number.isFinite(hp)) return 0;
  return Math.max(0, Math.min(100, (hp / maxHp) * 100));
}

export function getHealthColorTier(hp: number, maxHp: number): HealthColorTier {
  const pct = getHealthFillPercent(hp, maxHp);
  if (pct >= 70) return 'green';
  if (pct >= 30) return 'yellow';
  return 'red';
}

export function isCriticalHealth(hp: number, maxHp: number): boolean {
  if (!Number.isFinite(hp) || hp <= 0) return false;
  return getHealthFillPercent(hp, maxHp) < 30;
}

export function getEnergyFillPercent(energy: number): number {
  if (!Number.isFinite(energy)) return 0;
  return Math.max(0, Math.min(100, energy));
}

export function isEnergyFull(energy: number): boolean {
  return getEnergyFillPercent(energy) >= 100;
}
