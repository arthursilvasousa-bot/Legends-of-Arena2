import type { Classic4Profile, Classic4PhysicalBindings, ModernProfile, SixProfile, SixPhysicalBindings } from './types';

export const MODERN_PROFILE: ModernProfile = Object.freeze({
  kind: 'modern',
  id: 'modern',
});

/** Standard-layout indices for Modern (W3C mapping standard). */
export const MODERN_BUTTON_MAP = Object.freeze({
  kick: 0,
  grab: 1,
  punch: 2,
  block: 3,
  special1: 4,
  special2: 5,
  special3: 6,
  special4: 7,
  select: 8,
  pause: 9,
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15,
});

/** Eight fight actions (0–7); Start/Select optional. */
export const MODERN_MIN_BUTTON_COUNT = 8;
export const MODERN_MIN_AXIS_COUNT = 2;

/** Default movement for generic profiles in tests / explicit config. */
export const DEFAULT_AXIS_DIRECTION_BINDINGS = Object.freeze({
  axisHorizontal: 0,
  axisVertical: 1,
});

export function createClassic4Profile(
  id: string,
  bindings: Classic4PhysicalBindings
): Classic4Profile {
  return Object.freeze({
    kind: 'classic4',
    id,
    bindings: Object.freeze({ ...bindings }),
  });
}

export function createSixProfile(id: string, bindings: SixPhysicalBindings): SixProfile {
  return Object.freeze({
    kind: 'six',
    id,
    bindings: Object.freeze({ ...bindings }),
  });
}