/**
 * GAME-FEAT-01F-R01 — map axis direction capture to DirectionBindings.
 */

import type { DirectionBindings } from './profiles/types';
import type { CaptureResult } from './physicalCapture';

export type DirectionCaptureField = 'left' | 'right' | 'up' | 'down';

export function isDirectionCaptureField(field: string): field is DirectionCaptureField {
  return field === 'left' || field === 'right' || field === 'up' || field === 'down';
}

export function applyDirectionCapture(
  bindings: DirectionBindings,
  field: DirectionCaptureField,
  result: CaptureResult
): DirectionBindings {
  if (result.kind === 'dpad') {
    const next = { ...bindings };
    if (field === 'up') next.dpadUp = result.index;
    if (field === 'down') next.dpadDown = result.index;
    if (field === 'left') next.dpadLeft = result.index;
    if (field === 'right') next.dpadRight = result.index;
    return next;
  }
  if (result.kind !== 'axis') {
    return bindings;
  }
  const physicalPositive = result.direction === 'positive';
  const next = { ...bindings };
  if (field === 'left' || field === 'right') {
    next.axisHorizontal = result.axis;
    if (field === 'right') {
      next.invertHorizontal = !physicalPositive;
    } else {
      next.invertHorizontal = physicalPositive;
    }
  } else {
    next.axisVertical = result.axis;
    if (field === 'up') {
      next.invertVertical = physicalPositive;
    } else {
      next.invertVertical = !physicalPositive;
    }
  }
  return next;
}