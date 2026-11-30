/**
 * GAME-FEAT-01F — versioned local profile persistence (isolated from game settings).
 */

import type {
  Classic4PhysicalBindings,
  ComboResolverOptions,
  ControllerProfile,
  CustomPhysicalBindings,
  LogicalInputOptions,
  NormalizationOptions,
  ProfileKind,
  SixPhysicalBindings,
} from './profiles/types';
import {
  DEFAULT_COMBO_OPTIONS,
  DEFAULT_NORMALIZATION,
  DEFAULT_LOGICAL_INPUT_OPTIONS,
  normalizationOptionsForProfile,
  sanitizeComboOptions,
  sanitizeNormalizationOptions,
} from './profiles/types';
import { MODERN_PROFILE, createClassic4Profile, createSixProfile } from './profiles/presets';
import { DEFAULT_AXIS_DIRECTION_BINDINGS } from './profiles/presets';
import { validateProfile } from './profiles/validation';

export const INPUT_STORAGE_KEY = 'legends_arena_input_v1';
export const INPUT_STORAGE_SCHEMA_VERSION = 1 as const;

export interface SavedInputProfileV1 {
  schemaVersion: typeof INPUT_STORAGE_SCHEMA_VERSION;
  id: string;
  name: string;
  kind: ProfileKind;
  bindings?: Classic4PhysicalBindings | SixPhysicalBindings | CustomPhysicalBindings;
  normalization: NormalizationOptions;
  combo: ComboResolverOptions;
}

export interface InputStorageV1 {
  schemaVersion: typeof INPUT_STORAGE_SCHEMA_VERSION;
  profiles: SavedInputProfileV1[];
}

const PRESET_CLASSIC4_ID = 'preset-classic4';
const PRESET_SIX_ID = 'preset-six';

export function defaultInputStorage(): InputStorageV1 {
  return {
    schemaVersion: INPUT_STORAGE_SCHEMA_VERSION,
    profiles: [
      {
        schemaVersion: INPUT_STORAGE_SCHEMA_VERSION,
        id: MODERN_PROFILE.id,
        name: 'Modern (standard)',
        kind: 'modern',
        normalization: { ...DEFAULT_NORMALIZATION },
        combo: { ...DEFAULT_COMBO_OPTIONS },
      },
      {
        schemaVersion: INPUT_STORAGE_SCHEMA_VERSION,
        id: PRESET_CLASSIC4_ID,
        name: 'Classic4 (template)',
        kind: 'classic4',
        bindings: {
          a: 0,
          b: 1,
          c: 2,
          d: 3,
          ...DEFAULT_AXIS_DIRECTION_BINDINGS,
        },
        normalization: { ...DEFAULT_NORMALIZATION },
        combo: { ...DEFAULT_COMBO_OPTIONS },
      },
      {
        schemaVersion: INPUT_STORAGE_SCHEMA_VERSION,
        id: PRESET_SIX_ID,
        name: 'Six (template)',
        kind: 'six',
        bindings: {
          b1: 0,
          b2: 1,
          b3: 2,
          b4: 3,
          b5: 4,
          b6: 5,
          ...DEFAULT_AXIS_DIRECTION_BINDINGS,
        },
        normalization: { ...DEFAULT_NORMALIZATION },
        combo: { ...DEFAULT_COMBO_OPTIONS },
      },
    ],
  };
}

export function normalizeStorage(raw: unknown): InputStorageV1 {
  if (!raw || typeof raw !== 'object') return defaultInputStorage();
  const obj = raw as Partial<InputStorageV1>;
  if (obj.schemaVersion !== INPUT_STORAGE_SCHEMA_VERSION) return defaultInputStorage();
  if (!Array.isArray(obj.profiles)) return defaultInputStorage();
  const profiles: SavedInputProfileV1[] = [];
  for (const entry of obj.profiles) {
    const normalized = normalizeSavedProfile(entry);
    if (normalized) profiles.push(normalized);
  }
  if (profiles.length === 0) return defaultInputStorage();
  return { schemaVersion: INPUT_STORAGE_SCHEMA_VERSION, profiles };
}

function normalizeSavedProfile(entry: unknown): SavedInputProfileV1 | null {
  if (!entry || typeof entry !== 'object') return null;
  const e = entry as Partial<SavedInputProfileV1>;
  const kind = e.kind;
  if (kind !== 'modern' && kind !== 'classic4' && kind !== 'six' && kind !== 'custom') return null;
  if (typeof e.id !== 'string' || typeof e.name !== 'string') return null;
  const normalization = sanitizeNormalizationOptions({
    ...DEFAULT_NORMALIZATION,
    ...(e.normalization ?? {}),
  });
  const combo = sanitizeComboOptions({
    ...DEFAULT_COMBO_OPTIONS,
    ...(e.combo ?? {}),
  });
  if (kind === 'modern') {
    return {
      schemaVersion: INPUT_STORAGE_SCHEMA_VERSION,
      id: e.id,
      name: e.name,
      kind: 'modern',
      normalization,
      combo,
    };
  }
  if (!e.bindings || typeof e.bindings !== 'object') return null;
  return {
    schemaVersion: INPUT_STORAGE_SCHEMA_VERSION,
    id: e.id,
    name: e.name,
    kind,
    bindings: e.bindings as SavedInputProfileV1['bindings'],
    normalization,
    combo,
  };
}

export function loadInputStorage(): InputStorageV1 {
  if (typeof localStorage === 'undefined') return defaultInputStorage();
  try {
    const raw = localStorage.getItem(INPUT_STORAGE_KEY);
    if (!raw) return defaultInputStorage();
    return normalizeStorage(JSON.parse(raw) as unknown);
  } catch {
    return defaultInputStorage();
  }
}

export function saveInputStorage(storage: InputStorageV1): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(INPUT_STORAGE_KEY, JSON.stringify(storage));
    return true;
  } catch {
    return false;
  }
}

export function savedProfileToController(profile: SavedInputProfileV1): ControllerProfile | null {
  switch (profile.kind) {
    case 'modern':
      return MODERN_PROFILE;
    case 'classic4':
      if (!profile.bindings || !('a' in profile.bindings)) return null;
      return createClassic4Profile(profile.id, profile.bindings as Classic4PhysicalBindings);
    case 'six':
      if (!profile.bindings || !('b1' in profile.bindings)) return null;
      return createSixProfile(profile.id, profile.bindings as SixPhysicalBindings);
    case 'custom':
      if (!profile.bindings) return null;
      return Object.freeze({
        kind: 'custom',
        id: profile.id,
        bindings: Object.freeze({ ...profile.bindings }) as CustomPhysicalBindings,
      });
    default:
      return null;
  }
}

export function validateSavedForDevice(
  saved: SavedInputProfileV1,
  buttonCount: number,
  axisCount: number
): import('./profiles/types').ProfileValidationResult {
  const controller = savedProfileToController(saved);
  if (!controller) {
    return {
      valid: false,
      issues: [{ code: 'invalid_profile', message: 'Perfil inválido' }],
      coverage: 'limited',
      unavailable: [],
    };
  }
  return validateProfile(controller, { buttonCount, axisCount });
}

export function savedProfileToLogicalOptions(
  saved: SavedInputProfileV1,
  controller: ControllerProfile
): LogicalInputOptions {
  const base = normalizationOptionsForProfile(controller);
  const normalization = sanitizeNormalizationOptions({
    ...base,
    deadzone: saved.normalization.deadzone,
    triggerActivate: saved.normalization.triggerActivate,
    triggerRelease: saved.normalization.triggerRelease,
    triggerButtonIndices: base.triggerButtonIndices,
  });
  return {
    normalization,
    combo: sanitizeComboOptions(saved.combo ?? DEFAULT_COMBO_OPTIONS),
  };
}

export function logicalOptionsFromDraft(
  saved: SavedInputProfileV1,
  controller: ControllerProfile | null
): LogicalInputOptions {
  if (!controller) return DEFAULT_LOGICAL_INPUT_OPTIONS;
  return savedProfileToLogicalOptions(saved, controller);
}

export function createNewCustomProfileId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `custom_${Date.now()}`;
}

export const INPUT_PREFS_STORAGE_KEY = 'legends_arena_input_prefs_v1';

export type SlotPreferredMode = 'auto' | 'keyboard';

export interface InputPreferencesV1 {
  schemaVersion: 1;
  slotMode: { 1: SlotPreferredMode; 2: SlotPreferredMode };
  deviceProfileByKey: Record<string, string>;
}

export function defaultInputPreferences(): InputPreferencesV1 {
  return {
    schemaVersion: 1,
    slotMode: { 1: 'auto', 2: 'auto' },
    deviceProfileByKey: {},
  };
}

export function normalizeDevicePreferenceKey(browserId: string): string {
  const trimmed = String(browserId ?? '').trim().toLowerCase();
  return trimmed || '__unknown_gamepad__';
}

export function loadInputPreferences(): InputPreferencesV1 {
  if (typeof localStorage === 'undefined') return defaultInputPreferences();
  try {
    const raw = localStorage.getItem(INPUT_PREFS_STORAGE_KEY);
    if (!raw) return defaultInputPreferences();
    const parsed = JSON.parse(raw) as Partial<InputPreferencesV1> | null;
    if (!parsed || parsed.schemaVersion !== 1) return defaultInputPreferences();
    const p1: SlotPreferredMode = parsed.slotMode?.[1] === 'keyboard' ? 'keyboard' : 'auto';
    const p2: SlotPreferredMode = parsed.slotMode?.[2] === 'keyboard' ? 'keyboard' : 'auto';
    const deviceProfileByKey: Record<string, string> = {};
    if (parsed.deviceProfileByKey && typeof parsed.deviceProfileByKey === 'object') {
      for (const [k, v] of Object.entries(parsed.deviceProfileByKey)) {
        if (typeof k === 'string' && typeof v === 'string' && k.length > 0 && v.length > 0) {
          deviceProfileByKey[k] = v;
        }
      }
    }
    return { schemaVersion: 1, slotMode: { 1: p1, 2: p2 }, deviceProfileByKey };
  } catch {
    return defaultInputPreferences();
  }
}

export function saveInputPreferences(prefs: InputPreferencesV1): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(INPUT_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

export function setSlotInputModePreference(slot: 1 | 2, mode: SlotPreferredMode): InputPreferencesV1 {
  const prefs = loadInputPreferences();
  const next: InputPreferencesV1 = {
    ...prefs,
    slotMode: {
      ...prefs.slotMode,
      [slot]: mode,
    },
  };
  saveInputPreferences(next);
  return next;
}

export function setSavedProfileForDevice(browserId: string, profileId: string): InputPreferencesV1 {
  const prefs = loadInputPreferences();
  const key = normalizeDevicePreferenceKey(browserId);
  const next: InputPreferencesV1 = {
    ...prefs,
    deviceProfileByKey: {
      ...prefs.deviceProfileByKey,
      [key]: profileId,
    },
  };
  saveInputPreferences(next);
  return next;
}

export function getSavedProfileIdForDevice(browserId: string): string | null {
  const prefs = loadInputPreferences();
  return prefs.deviceProfileByKey[normalizeDevicePreferenceKey(browserId)] ?? null;
}

export function resolveSavedProfileForDevice(
  browserId: string
): { profile: ControllerProfile; logicalOptions: LogicalInputOptions } | null {
  const profileId = getSavedProfileIdForDevice(browserId);
  if (!profileId) return null;
  const storage = loadInputStorage();
  const saved = storage.profiles.find((p) => p.id === profileId);
  if (!saved) return null;
  const controller = savedProfileToController(saved);
  if (!controller) return null;
  return {
    profile: controller,
    logicalOptions: savedProfileToLogicalOptions(saved, controller),
  };
}

export { PRESET_CLASSIC4_ID, PRESET_SIX_ID };