/** GAME-FEAT-01D — controller profile contracts. */

export type ProfileKind = 'modern' | 'classic4' | 'six' | 'custom';

export type ActionCoverage = 'full' | 'limited';

export type FightActionId =
  | 'punch'
  | 'kick'
  | 'grab'
  | 'block'
  | 'special1'
  | 'special2'
  | 'special3'
  | 'special4';

export type OptionalActionId = 'pause' | 'select';

export type UnavailableActionId = FightActionId | OptionalActionId;

export interface DirectionBindings {
  readonly axisHorizontal?: number;
  readonly axisVertical?: number;
  readonly invertHorizontal?: boolean;
  readonly invertVertical?: boolean;
  readonly dpadUp?: number;
  readonly dpadDown?: number;
  readonly dpadLeft?: number;
  readonly dpadRight?: number;
}

export interface Classic4PhysicalBindings extends DirectionBindings {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly start?: number;
  readonly select?: number;
  /** Analog trigger indices with hysteresis (empty default = digital only). */
  readonly analogTriggerIndices?: readonly number[];
}

export interface SixPhysicalBindings extends DirectionBindings {
  readonly b1: number;
  readonly b2: number;
  readonly b3: number;
  readonly b4: number;
  readonly b5: number;
  readonly b6: number;
  readonly start?: number;
  readonly select?: number;
  readonly analogTriggerIndices?: readonly number[];
}

export interface CustomPhysicalBindings extends DirectionBindings {
  readonly punch?: number;
  readonly kick?: number;
  readonly grab?: number;
  readonly block?: number;
  readonly special1?: number;
  readonly special2?: number;
  readonly special3?: number;
  readonly special4?: number;
  readonly pause?: number;
  readonly select?: number;
  readonly analogTriggerIndices?: readonly number[];
}

export interface ModernProfile {
  readonly kind: 'modern';
  readonly id: 'modern';
}

export interface Classic4Profile {
  readonly kind: 'classic4';
  readonly id: string;
  readonly bindings: Classic4PhysicalBindings;
}

export interface SixProfile {
  readonly kind: 'six';
  readonly id: string;
  readonly bindings: SixPhysicalBindings;
}

export interface CustomProfile {
  readonly kind: 'custom';
  readonly id: string;
  readonly bindings: CustomPhysicalBindings;
}

export type ControllerProfile = ModernProfile | Classic4Profile | SixProfile | CustomProfile;

export interface ProfileValidationIssue {
  readonly code: string;
  readonly message: string;
  readonly field?: string;
}

export interface ProfileValidationResult {
  readonly valid: boolean;
  readonly issues: readonly ProfileValidationIssue[];
  readonly coverage: ActionCoverage;
  readonly unavailable: readonly UnavailableActionId[];
}

export interface NormalizationOptions {
  /** Directional stick deadzone, default 0.2 (20%). */
  readonly deadzone: number;
  /** Analog trigger activation threshold, default 0.55. */
  readonly triggerActivate: number;
  /** Analog trigger release threshold, default 0.40. */
  readonly triggerRelease: number;
  /** Button indices treated as analog triggers with hysteresis (Modern: 6,7). */
  readonly triggerButtonIndices: readonly number[];
}

export interface ComboResolverOptions {
  /** Combo recognition window in ms, default 80. Clamped to 40..150. */
  readonly comboWindowMs: number;
}

export interface LogicalInputOptions {
  readonly normalization: NormalizationOptions;
  readonly combo: ComboResolverOptions;
}

export const DEFAULT_NORMALIZATION: NormalizationOptions = {
  deadzone: 0.2,
  triggerActivate: 0.55,
  triggerRelease: 0.4,
  triggerButtonIndices: [6, 7],
};

export const DEFAULT_COMBO_OPTIONS: ComboResolverOptions = {
  comboWindowMs: 80,
};

export const DEFAULT_LOGICAL_INPUT_OPTIONS: LogicalInputOptions = {
  normalization: DEFAULT_NORMALIZATION,
  combo: DEFAULT_COMBO_OPTIONS,
};

export function sanitizeNormalizationOptions(options: NormalizationOptions): NormalizationOptions {
  const deadzone = Number.isFinite(options.deadzone)
    ? Math.min(0.95, Math.max(0, options.deadzone))
    : DEFAULT_NORMALIZATION.deadzone;
  const triggerActivate = Number.isFinite(options.triggerActivate)
    ? Math.min(1, Math.max(0.01, options.triggerActivate))
    : DEFAULT_NORMALIZATION.triggerActivate;
  let triggerRelease = Number.isFinite(options.triggerRelease)
    ? Math.min(triggerActivate, Math.max(0, options.triggerRelease))
    : DEFAULT_NORMALIZATION.triggerRelease;
  if (triggerRelease >= triggerActivate) {
    triggerRelease = Math.max(0, triggerActivate - 0.05);
  }
  return {
    deadzone,
    triggerActivate,
    triggerRelease,
    triggerButtonIndices: [...options.triggerButtonIndices],
  };
}

export function sanitizeComboOptions(options: ComboResolverOptions): ComboResolverOptions {
  const comboWindowMs = Number.isFinite(options.comboWindowMs)
    ? Math.min(150, Math.max(40, options.comboWindowMs))
    : DEFAULT_COMBO_OPTIONS.comboWindowMs;
  return { comboWindowMs };
}

export function normalizationOptionsForProfile(profile: ControllerProfile): NormalizationOptions {
  const base = sanitizeNormalizationOptions(DEFAULT_NORMALIZATION);
  if (profile.kind === 'modern') {
    return { ...base, triggerButtonIndices: [6, 7] };
  }
  const analog =
    profile.kind === 'classic4'
      ? profile.bindings.analogTriggerIndices
      : profile.kind === 'six'
        ? profile.bindings.analogTriggerIndices
        : profile.bindings.analogTriggerIndices;
  return {
    ...base,
    triggerButtonIndices: analog ? [...analog] : [],
  };
}