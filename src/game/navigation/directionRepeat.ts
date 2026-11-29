import type { NavDirection } from './types';
import { NAV_REPEAT_INITIAL_DELAY_MS, NAV_REPEAT_INTERVAL_MS } from './types';

export interface DirectionRepeatState {
  active: NavDirection | null;
  firstFired: boolean;
  nextAtMs: number;
}

export function createDirectionRepeatState(): DirectionRepeatState {
  return { active: null, firstFired: false, nextAtMs: 0 };
}

/** Returns true when a repeated navigation step should fire for a held direction. */
export function tickDirectionRepeat(
  state: DirectionRepeatState,
  held: NavDirection | null,
  nowMs: number
): boolean {
  if (!held) {
    state.active = null;
    state.firstFired = false;
    state.nextAtMs = 0;
    return false;
  }
  if (state.active !== held) {
    state.active = held;
    state.firstFired = true;
    state.nextAtMs = nowMs + NAV_REPEAT_INITIAL_DELAY_MS;
    return true;
  }
  if (!state.firstFired) {
    state.firstFired = true;
    return true;
  }
  if (nowMs >= state.nextAtMs) {
    state.nextAtMs = nowMs + NAV_REPEAT_INTERVAL_MS;
    return true;
  }
  return false;
}