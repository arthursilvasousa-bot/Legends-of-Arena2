import type { DeviceSnapshot } from '../types';
import type {
  ActionCoverage,
  Classic4PhysicalBindings,
  ControllerProfile,
  CustomPhysicalBindings,
  ModernProfile,
  ProfileValidationIssue,
  ProfileValidationResult,
  SixPhysicalBindings,
  UnavailableActionId,
  DirectionBindings,
} from './types';
import {
  DEFAULT_AXIS_DIRECTION_BINDINGS,
  MODERN_BUTTON_MAP,
  MODERN_MIN_AXIS_COUNT,
  MODERN_MIN_BUTTON_COUNT,
  MODERN_PROFILE,
  createClassic4Profile,
} from './presets';
import { hasHorizontalMovement, hasVerticalMovement } from '../directionConfig';

function pushIndexIssue(
  issues: ProfileValidationIssue[],
  field: string,
  index: number,
  buttonCount: number
): void {
  if (!Number.isInteger(index) || index < 0) {
    issues.push({ code: 'invalid_index', message: `${field} must be a non-negative integer`, field });
    return;
  }
  if (index >= buttonCount) {
    issues.push({
      code: 'index_out_of_range',
      message: `${field} index ${index} exceeds device buttonCount ${buttonCount}`,
      field,
    });
  }
}

function detectConflicts(indices: { field: string; index: number }[]): ProfileValidationIssue[] {
  const seen = new Map<number, string>();
  const issues: ProfileValidationIssue[] = [];
  for (const { field, index } of indices) {
    const prev = seen.get(index);
    if (prev !== undefined && prev !== field) {
      issues.push({
        code: 'binding_conflict',
        message: `Indices ${prev} and ${field} both map to button ${index}`,
        field,
      });
    }
    seen.set(index, field);
  }
  return issues;
}

function validateDirectionBindings(
  bindings: Classic4PhysicalBindings | SixPhysicalBindings | CustomPhysicalBindings,
  buttonCount: number,
  axisCount: number
): ProfileValidationIssue[] {
  const issues: ProfileValidationIssue[] = [];
  const dirKeys: { field: string; index?: number; axis?: number }[] = [];
  if (bindings.dpadUp !== undefined) dirKeys.push({ field: 'dpadUp', index: bindings.dpadUp });
  if (bindings.dpadDown !== undefined) dirKeys.push({ field: 'dpadDown', index: bindings.dpadDown });
  if (bindings.dpadLeft !== undefined) dirKeys.push({ field: 'dpadLeft', index: bindings.dpadLeft });
  if (bindings.dpadRight !== undefined) dirKeys.push({ field: 'dpadRight', index: bindings.dpadRight });
  if (
    bindings.dpadUp !== undefined &&
    bindings.dpadDown !== undefined &&
    bindings.dpadUp === bindings.dpadDown
  ) {
    issues.push({ code: 'direction_conflict', message: 'dpadUp and dpadDown share the same index', field: 'dpadDown' });
  }
  if (
    bindings.dpadLeft !== undefined &&
    bindings.dpadRight !== undefined &&
    bindings.dpadLeft === bindings.dpadRight
  ) {
    issues.push({
      code: 'direction_conflict',
      message: 'dpadLeft and dpadRight share the same index',
      field: 'dpadRight',
    });
  }
  if (
    bindings.axisHorizontal !== undefined &&
    bindings.axisVertical !== undefined &&
    bindings.axisHorizontal === bindings.axisVertical
  ) {
    issues.push({
      code: 'direction_conflict',
      message: 'axisHorizontal and axisVertical must not share the same index',
      field: 'axisVertical',
    });
  }
  if (bindings.axisHorizontal !== undefined) dirKeys.push({ field: 'axisHorizontal', axis: bindings.axisHorizontal });
  if (bindings.axisVertical !== undefined) dirKeys.push({ field: 'axisVertical', axis: bindings.axisVertical });
  for (const entry of dirKeys) {
    if (entry.index !== undefined) pushIndexIssue(issues, entry.field, entry.index, buttonCount);
    if (entry.axis !== undefined) {
      if (!Number.isInteger(entry.axis) || entry.axis < 0 || entry.axis >= axisCount) {
        issues.push({
          code: 'invalid_axis_index',
          message: `${entry.field} axis ${entry.axis} out of range (axisCount ${axisCount})`,
          field: entry.field,
        });
      }
    }
  }
  const config = directionConfigFromProfileBindings(bindings);
  if (!hasHorizontalMovement(config) || !hasVerticalMovement(config)) {
    issues.push({
      code: 'insufficient_movement',
      message: 'Profile must provide horizontal and vertical movement bindings',
    });
  }
  const actionEntries: { field: string; index: number }[] = [];
  if ('a' in bindings) {
    actionEntries.push(
      { field: 'a', index: bindings.a },
      { field: 'b', index: bindings.b },
      { field: 'c', index: bindings.c },
      { field: 'd', index: bindings.d }
    );
  }
  if ('b1' in bindings) {
    for (const key of ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'] as const) {
      actionEntries.push({ field: key, index: bindings[key] });
    }
  }
  if ('punch' in bindings) {
    for (const key of ['punch', 'kick', 'grab', 'block', 'special1', 'special2', 'special3', 'special4'] as const) {
      const idx = bindings[key];
      if (idx !== undefined) actionEntries.push({ field: key, index: idx });
    }
  }
  const dirIndices = dirKeys.filter((d) => d.index !== undefined).map((d) => d.index!);
  const pauseIdx =
    'start' in bindings && bindings.start !== undefined
      ? bindings.start
      : 'pause' in bindings && bindings.pause !== undefined
        ? bindings.pause
        : undefined;
  if (pauseIdx !== undefined && dirIndices.includes(pauseIdx)) {
    issues.push({
      code: 'direction_action_conflict',
      message: `Pause/Start shares directional button index ${pauseIdx}`,
      field: 'start',
    });
  }
  for (const action of actionEntries) {
    if (dirIndices.includes(action.index)) {
      issues.push({
        code: 'direction_action_conflict',
        message: `Direction and action share button index ${action.index}`,
        field: action.field,
      });
    }
  }
  return issues;
}

function directionConfigFromProfileBindings(bindings: DirectionBindings) {
  return {
    axisHorizontal: bindings.axisHorizontal ?? null,
    axisVertical: bindings.axisVertical ?? null,
    invertHorizontal: bindings.invertHorizontal ?? false,
    invertVertical: bindings.invertVertical ?? false,
    dpadUp: bindings.dpadUp ?? null,
    dpadDown: bindings.dpadDown ?? null,
    dpadLeft: bindings.dpadLeft ?? null,
    dpadRight: bindings.dpadRight ?? null,
  };
}

function validateClassic4Bindings(
  bindings: Classic4PhysicalBindings,
  buttonCount: number,
  axisCount: number
): ProfileValidationIssue[] {
  const issues: ProfileValidationIssue[] = [];
  const entries: { field: string; index: number }[] = [];
  for (const key of ['a', 'b', 'c', 'd'] as const) {
    pushIndexIssue(issues, key, bindings[key], buttonCount);
    entries.push({ field: key, index: bindings[key] });
  }
  if (bindings.start !== undefined) {
    pushIndexIssue(issues, 'start', bindings.start, buttonCount);
    entries.push({ field: 'start', index: bindings.start });
  }
  if (bindings.select !== undefined) {
    pushIndexIssue(issues, 'select', bindings.select, buttonCount);
    entries.push({ field: 'select', index: bindings.select });
  }
  issues.push(...detectConflicts(entries));
  issues.push(...validateDirectionBindings(bindings, buttonCount, axisCount));
  return issues;
}

function validateSixBindings(
  bindings: SixPhysicalBindings,
  buttonCount: number,
  axisCount: number
): ProfileValidationIssue[] {
  const issues: ProfileValidationIssue[] = [];
  const entries: { field: string; index: number }[] = [];
  for (const key of ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'] as const) {
    pushIndexIssue(issues, key, bindings[key], buttonCount);
    entries.push({ field: key, index: bindings[key] });
  }
  if (bindings.start !== undefined) {
    pushIndexIssue(issues, 'start', bindings.start, buttonCount);
    entries.push({ field: 'start', index: bindings.start });
  }
  if (bindings.select !== undefined) {
    pushIndexIssue(issues, 'select', bindings.select, buttonCount);
    entries.push({ field: 'select', index: bindings.select });
  }
  issues.push(...detectConflicts(entries));
  issues.push(...validateDirectionBindings(bindings, buttonCount, axisCount));
  return issues;
}

function validateCustomBindings(
  bindings: CustomPhysicalBindings,
  buttonCount: number,
  axisCount: number
): ProfileValidationIssue[] {
  const issues: ProfileValidationIssue[] = [];
  const entries: { field: string; index: number }[] = [];
  for (const key of [
    'punch',
    'kick',
    'grab',
    'block',
    'special1',
    'special2',
    'special3',
    'special4',
    'pause',
    'select',
  ] as const) {
    const index = bindings[key];
    if (index === undefined) continue;
    pushIndexIssue(issues, key, index, buttonCount);
    entries.push({ field: key, index });
  }
  issues.push(...detectConflicts(entries));
  issues.push(...validateDirectionBindings(bindings, buttonCount, axisCount));
  return issues;
}

function classic4Unavailable(): UnavailableActionId[] {
  return [];
}

function sixUnavailable(): UnavailableActionId[] {
  return [];
}

function customUnavailable(bindings: CustomPhysicalBindings): UnavailableActionId[] {
  const missing: UnavailableActionId[] = [];
  for (const key of [
    'punch',
    'kick',
    'grab',
    'block',
    'special1',
    'special2',
    'special3',
    'special4',
  ] as const) {
    if (bindings[key] === undefined) missing.push(key);
  }
  return missing;
}

function coverageFromUnavailable(unavailable: readonly UnavailableActionId[]): ActionCoverage {
  return unavailable.length === 0 ? 'full' : 'limited';
}

export function validateProfile(
  profile: ControllerProfile,
  capabilities: { buttonCount: number; axisCount: number }
): ProfileValidationResult {
  const issues: ProfileValidationIssue[] = [];
  let unavailable: UnavailableActionId[] = [];

  switch (profile.kind) {
    case 'modern': {
      if (capabilities.buttonCount < MODERN_MIN_BUTTON_COUNT) {
        issues.push({
          code: 'insufficient_buttons',
          message: `Modern profile requires at least ${MODERN_MIN_BUTTON_COUNT} buttons`,
        });
      }
      if (capabilities.axisCount < MODERN_MIN_AXIS_COUNT) {
        issues.push({
          code: 'insufficient_axes',
          message: `Modern profile requires at least ${MODERN_MIN_AXIS_COUNT} axes`,
        });
      }
      unavailable = [];
      break;
    }
    case 'classic4':
      issues.push(...validateClassic4Bindings(profile.bindings, capabilities.buttonCount, capabilities.axisCount));
      unavailable = classic4Unavailable();
      if (capabilities.buttonCount < 4) {
        issues.push({ code: 'insufficient_capabilities', message: 'Classic4 requires at least 4 buttons' });
      }
      break;
    case 'six':
      issues.push(...validateSixBindings(profile.bindings, capabilities.buttonCount, capabilities.axisCount));
      unavailable = sixUnavailable();
      if (capabilities.buttonCount < 6) {
        issues.push({ code: 'insufficient_capabilities', message: 'Six requires at least 6 buttons' });
      }
      break;
    case 'custom':
      issues.push(...validateCustomBindings(profile.bindings, capabilities.buttonCount, capabilities.axisCount));
      unavailable = customUnavailable(profile.bindings);
      break;
  }

  const valid = issues.length === 0;
  return {
    valid,
    issues,
    coverage: valid ? coverageFromUnavailable(unavailable) : 'limited',
    unavailable,
  };
}

export function validateProfileForSnapshot(
  profile: ControllerProfile,
  snapshot: DeviceSnapshot
): ProfileValidationResult {
  return validateProfile(profile, snapshot.capabilities);
}

export function recommendModernProfile(snapshot: DeviceSnapshot): ModernProfile | null {
  if (snapshot.mapping !== 'standard') return null;
  if (snapshot.capabilities.buttonCount < MODERN_MIN_BUTTON_COUNT) return null;
  if (snapshot.capabilities.axisCount < MODERN_MIN_AXIS_COUNT) return null;
  const validation = validateProfile(MODERN_PROFILE, snapshot.capabilities);
  return validation.valid ? MODERN_PROFILE : null;
}

/**
 * Fallback profile for Bluetooth / generic HID gamepads reporting mapping === ""
 * when sufficient buttons and dual axes exist.
 */
export function recommendCompatibleFallbackProfile(snapshot: DeviceSnapshot): ControllerProfile | null {
  if (snapshot.mapping !== '') return null;
  const { buttonCount, axisCount } = snapshot.capabilities;
  if (axisCount < MODERN_MIN_AXIS_COUNT) return null;

  if (buttonCount >= MODERN_MIN_BUTTON_COUNT) {
    const m = MODERN_BUTTON_MAP;
    const bindings: CustomPhysicalBindings = {
      kick: m.kick,
      grab: m.grab,
      punch: m.punch,
      block: m.block,
      special1: m.special1,
      special2: m.special2,
      special3: m.special3,
      special4: m.special4,
      ...(buttonCount > m.select ? { select: m.select } : {}),
      ...(buttonCount > m.pause ? { pause: m.pause } : {}),
      ...(buttonCount >= 16
        ? {
            dpadUp: m.dpadUp,
            dpadDown: m.dpadDown,
            dpadLeft: m.dpadLeft,
            dpadRight: m.dpadRight,
          }
        : {}),
      ...DEFAULT_AXIS_DIRECTION_BINDINGS,
      analogTriggerIndices: [6, 7],
    };
    const custom: ControllerProfile = Object.freeze({
      kind: 'custom',
      id: 'auto-hid-standard-like',
      bindings: Object.freeze(bindings),
    });
    if (validateProfile(custom, snapshot.capabilities).valid) {
      return custom;
    }
  }

  if (buttonCount >= 4) {
    const classic = createClassic4Profile('auto-hid-classic4', {
      a: 0,
      b: 1,
      c: 2,
      d: 3,
      ...(buttonCount > 9 ? { start: 9 } : buttonCount > 7 ? { start: 7 } : {}),
      ...DEFAULT_AXIS_DIRECTION_BINDINGS,
    });
    if (validateProfile(classic, snapshot.capabilities).valid) {
      return classic;
    }
  }

  return null;
}

export function canOperateWithoutStart(profile: ControllerProfile): boolean {
  if (profile.kind === 'modern') return true;
  if (profile.kind === 'classic4') return profile.bindings.start === undefined;
  if (profile.kind === 'six') return profile.bindings.start === undefined;
  return profile.bindings.pause === undefined;
}