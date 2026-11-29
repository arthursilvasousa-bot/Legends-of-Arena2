/**
 * GAME-FEAT-01D — physical snapshot normalization (read-only input).
 *
 * Opposite directions on the same axis simultaneously yield neutral on that axis.
 * D-pad and analog pointing the same way collapse to a single logical direction.
 */

import type { DeviceSnapshot } from './types';
import type { NormalizationOptions } from './profiles/types';
import { DEFAULT_NORMALIZATION, sanitizeNormalizationOptions } from './profiles/types';
import {
  MODERN_DIRECTION_CONFIG,
  type DirectionSourceConfig,
} from './directionConfig';

export type AxisDirection = 'negative' | 'positive' | 'neutral';

export interface NormalizedButtonState {
  readonly index: number;
  readonly pressed: boolean;
  readonly value: number;
  readonly touched: boolean;
  readonly rising: boolean;
  readonly falling: boolean;
}

export interface NormalizedDirections {
  readonly left: boolean;
  readonly right: boolean;
  readonly up: boolean;
  readonly down: boolean;
}

export interface NormalizedPhysicalFrame {
  readonly buttons: ReadonlyMap<number, NormalizedButtonState>;
  readonly directions: NormalizedDirections;
}

export interface NormalizerSessionState {
  readonly triggerLatched: Map<number, boolean>;
  readonly prevPressed: Map<number, boolean>;
}

export function createNormalizerState(): NormalizerSessionState {
  return {
    triggerLatched: new Map(),
    prevPressed: new Map(),
  };
}

export function resetNormalizerState(state: NormalizerSessionState): void {
  state.triggerLatched.clear();
  state.prevPressed.clear();
}

function sanitizeAxis(value: number | undefined): number {
  if (value === undefined) return 0;
  if (!Number.isFinite(value)) return 0;
  if (value > 1) return 1;
  if (value < -1) return -1;
  return value;
}

function axisDirection(value: number, deadzone: number): AxisDirection {
  if (value <= -deadzone) return 'negative';
  if (value >= deadzone) return 'positive';
  return 'neutral';
}

/**
 * Resolves trigger hysteresis for a button index. Independent of directional deadzone.
 */
export function resolveTriggerPressed(
  index: number,
  value: number,
  browserPressed: boolean,
  latched: Map<number, boolean>,
  activate: number,
  release: number,
  isTriggerIndex: boolean
): boolean {
  if (!isTriggerIndex) {
    return browserPressed;
  }
  const was = latched.get(index) ?? false;
  let next = was;
  if (!was && value >= activate) next = true;
  else if (was && value <= release) next = false;
  latched.set(index, next);
  return next;
}

function readButton(
  snapshot: DeviceSnapshot,
  index: number,
  prevPressed: Map<number, boolean>,
  latched: Map<number, boolean>,
  options: NormalizationOptions
): NormalizedButtonState {
  const raw = snapshot.buttons[index];
  const isTrigger = options.triggerButtonIndices.includes(index);
  const value = raw?.value ?? 0;
  const browserPressed = raw?.pressed ?? false;
  const pressed = resolveTriggerPressed(
    index,
    value,
    browserPressed,
    latched,
    options.triggerActivate,
    options.triggerRelease,
    isTrigger
  );
  const was = prevPressed.get(index) ?? false;
  prevPressed.set(index, pressed);
  return Object.freeze({
    index,
    pressed,
    value: Number.isFinite(value) ? value : 0,
    touched: raw?.touched ?? false,
    rising: pressed && !was,
    falling: !pressed && was,
  });
}

function mergeDirection(
  analog: AxisDirection,
  dpadNegative: boolean,
  dpadPositive: boolean
): { negative: boolean; positive: boolean } {
  const neg = analog === 'negative' || dpadNegative;
  const pos = analog === 'positive' || dpadPositive;
  if (neg && pos) return { negative: false, positive: false };
  return { negative: neg, positive: pos };
}

export function normalizePhysicalFrame(
  snapshot: DeviceSnapshot,
  state: NormalizerSessionState,
  options: NormalizationOptions = DEFAULT_NORMALIZATION,
  directionConfig: DirectionSourceConfig = MODERN_DIRECTION_CONFIG
): NormalizedPhysicalFrame {
  const normOptions = sanitizeNormalizationOptions(options);
  const buttons = new Map<number, NormalizedButtonState>();
  const needed = new Set<number>();
  for (let i = 0; i < snapshot.buttons.length; i++) needed.add(i);
  for (const idx of normOptions.triggerButtonIndices) needed.add(idx);
  for (const idx of [
    directionConfig.dpadUp,
    directionConfig.dpadDown,
    directionConfig.dpadLeft,
    directionConfig.dpadRight,
    8,
    9,
    12,
    13,
    14,
    15,
  ]) {
    if (idx !== null) needed.add(idx);
  }

  for (const index of needed) {
    if (index < snapshot.buttons.length || normOptions.triggerButtonIndices.includes(index)) {
      buttons.set(
        index,
        readButton(snapshot, index, state.prevPressed, state.triggerLatched, normOptions)
      );
    }
  }

  const deadzone = normOptions.deadzone;
  let rawH = 0;
  if (directionConfig.axisHorizontal !== null) {
    rawH = sanitizeAxis(snapshot.axes[directionConfig.axisHorizontal]);
    if (directionConfig.invertHorizontal) rawH = -rawH;
  }
  let rawV = 0;
  if (directionConfig.axisVertical !== null) {
    rawV = sanitizeAxis(snapshot.axes[directionConfig.axisVertical]);
    if (directionConfig.invertVertical) rawV = -rawV;
  }
  const h = axisDirection(rawH, deadzone);
  const v = axisDirection(rawV, deadzone);

  const dpadNegH =
    directionConfig.dpadLeft !== null
      ? (buttons.get(directionConfig.dpadLeft)?.pressed ?? false)
      : false;
  const dpadPosH =
    directionConfig.dpadRight !== null
      ? (buttons.get(directionConfig.dpadRight)?.pressed ?? false)
      : false;
  const dpadNegV =
    directionConfig.dpadUp !== null ? (buttons.get(directionConfig.dpadUp)?.pressed ?? false) : false;
  const dpadPosV =
    directionConfig.dpadDown !== null
      ? (buttons.get(directionConfig.dpadDown)?.pressed ?? false)
      : false;

  const horiz = mergeDirection(h, dpadNegH, dpadPosH);
  const vert = mergeDirection(v, dpadNegV, dpadPosV);

  const directions: NormalizedDirections = Object.freeze({
    left: horiz.negative,
    right: horiz.positive,
    up: vert.negative,
    down: vert.positive,
  });

  return Object.freeze({ buttons, directions });
}