export type {
  DeviceCapabilities,
  DeviceRegistryView,
  DeviceSessionRecord,
  DeviceSessionId,
  DeviceSnapshot,
  GamepadApiStatus,
  InputRuntimeView,
  PollingMode,
} from './types';

export {
  createBrowserGamepadSource,
  createMockGamepadSource,
  normalizeRawGamepad,
  type GamepadSource,
  type RawGamepadData,
} from './gamepadSource';

export { DeviceRegistry } from './deviceRegistry';
export { createDeviceSnapshot, deriveCapabilities } from './snapshot';

export {
  InputRuntime,
  IDLE_POLL_INTERVAL_MS,
  getInstalledInputRuntime,
  installInputRuntime,
  type InputRuntimeDeps,
  type InputRuntimePublication,
  type InputRuntimeSubscriber,
} from './runtime';

export { useInputRuntimeLifecycle } from './react';

export type {
  ProfileKind,
  ActionCoverage,
  ControllerProfile,
  ModernProfile,
  Classic4Profile,
  SixProfile,
  CustomProfile,
  Classic4PhysicalBindings,
  SixPhysicalBindings,
  CustomPhysicalBindings,
  ProfileValidationResult,
  NormalizationOptions,
  ComboResolverOptions,
  LogicalInputOptions,
} from './profiles/types';

export {
  MODERN_PROFILE,
  MODERN_BUTTON_MAP,
  createClassic4Profile,
  createSixProfile,
} from './profiles/presets';

export {
  validateProfile,
  validateProfileForSnapshot,
  recommendModernProfile,
  canOperateWithoutStart,
} from './profiles/validation';

export {
  normalizePhysicalFrame,
  createNormalizerState,
  resetNormalizerState,
  resolveTriggerPressed,
  type NormalizedPhysicalFrame,
  type NormalizerSessionState,
} from './normalization';

export {
  directionConfigForProfile,
  MODERN_DIRECTION_CONFIG,
  type DirectionSourceConfig,
} from './directionConfig';

export {
  sanitizeNormalizationOptions,
  sanitizeComboOptions,
  normalizationOptionsForProfile,
} from './profiles/types';

export {
  LogicalInputSession,
  LogicalInputAdapter,
  createEmptyLogicalFrame,
  type LogicalInputFrame,
  type LogicalInputView,
} from './logicalInput';

export { ComboResolver, type ComboResolverOutput } from './comboResolver';

export {
  CombatInputRouter,
  logicalFrameToInputState,
  type PlayerSlot,
  type CombatInputSource,
  type SlotAssignment,
  type CombatInputRouterPublicView,
  type SlotRecoveryPending,
} from './combatInputRouter';

export {
  buildKeyboardP1Input,
  buildKeyboardP2Input,
  applyKeyboardKeyDown,
  type TouchHeldState,
  type KeyboardQueues,
} from './keyboardCombatInput';