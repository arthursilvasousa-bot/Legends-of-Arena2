import type { ControllerProfile, DirectionBindings } from './profiles/types';
import { MODERN_BUTTON_MAP } from './profiles/presets';

export interface DirectionSourceConfig {
  readonly axisHorizontal: number | null;
  readonly axisVertical: number | null;
  readonly invertHorizontal: boolean;
  readonly invertVertical: boolean;
  readonly dpadUp: number | null;
  readonly dpadDown: number | null;
  readonly dpadLeft: number | null;
  readonly dpadRight: number | null;
}

export const MODERN_DIRECTION_CONFIG: DirectionSourceConfig = Object.freeze({
  axisHorizontal: 0,
  axisVertical: 1,
  invertHorizontal: false,
  invertVertical: false,
  dpadUp: MODERN_BUTTON_MAP.dpadUp,
  dpadDown: MODERN_BUTTON_MAP.dpadDown,
  dpadLeft: MODERN_BUTTON_MAP.dpadLeft,
  dpadRight: MODERN_BUTTON_MAP.dpadRight,
});

export function directionConfigFromBindings(bindings?: DirectionBindings): DirectionSourceConfig {
  if (!bindings) {
    return Object.freeze({
      axisHorizontal: null,
      axisVertical: null,
      invertHorizontal: false,
      invertVertical: false,
      dpadUp: null,
      dpadDown: null,
      dpadLeft: null,
      dpadRight: null,
    });
  }
  return Object.freeze({
    axisHorizontal: bindings.axisHorizontal ?? null,
    axisVertical: bindings.axisVertical ?? null,
    invertHorizontal: bindings.invertHorizontal ?? false,
    invertVertical: bindings.invertVertical ?? false,
    dpadUp: bindings.dpadUp ?? null,
    dpadDown: bindings.dpadDown ?? null,
    dpadLeft: bindings.dpadLeft ?? null,
    dpadRight: bindings.dpadRight ?? null,
  });
}

export function directionConfigForProfile(profile: ControllerProfile): DirectionSourceConfig {
  switch (profile.kind) {
    case 'modern':
      return MODERN_DIRECTION_CONFIG;
    case 'classic4':
    case 'six':
    case 'custom':
      return directionConfigFromBindings(profile.bindings);
  }
}

export function hasHorizontalMovement(config: DirectionSourceConfig): boolean {
  return (
    config.axisHorizontal !== null ||
    config.dpadLeft !== null ||
    config.dpadRight !== null
  );
}

export function hasVerticalMovement(config: DirectionSourceConfig): boolean {
  return config.axisVertical !== null || config.dpadUp !== null || config.dpadDown !== null;
}