export interface PairDisplayState {
  readonly pairCode: string;
  readonly expiresAtMs: number;
}

export function pairDisplayFromHostState(
  pairCode: string | null,
  expiresAtMs: number | null,
  now = Date.now()
): PairDisplayState | null {
  if (!pairCode || !expiresAtMs || expiresAtMs <= now) return null;
  return { pairCode, expiresAtMs };
}

export function secondsRemaining(expiresAtMs: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((expiresAtMs - now) / 1000));
}