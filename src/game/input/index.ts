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
  formatGamepadDisplayName,
  normalizeBrowserGamepad,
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
  recommendCompatibleFallbackProfile,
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
  effectiveNormalizationForSession,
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

export { MobileInputBridge } from './mobile/mobileInputBridge';
export { MobileHostClient } from './mobile/mobileHostClient';
export { getMobileHostSession, resetMobileHostSessionForTests } from './mobile/mobileHostSession';

export {
  buildKeyboardP1Input,
  buildKeyboardP2Input,
  applyKeyboardKeyDown,
  type TouchHeldState,
  type KeyboardQueues,
} from './keyboardCombatInput';

export {
  PhysicalInputCapture,
  type CaptureTarget,
  type CaptureResult,
  type CaptureState,
} from './physicalCapture';

export {
  INPUT_STORAGE_KEY,
  INPUT_STORAGE_SCHEMA_VERSION,
  loadInputStorage,
  saveInputStorage,
  defaultInputStorage,
  normalizeStorage,
  savedProfileToController,
  validateSavedForDevice,
  createNewCustomProfileId,
  PRESET_CLASSIC4_ID,
  PRESET_SIX_ID,
  type SavedInputProfileV1,
  type InputStorageV1,
} from './inputPersistence';

export { bindingFieldsForKind, createEmptyDraft, fieldLabel, type BindingField } from './profileDraft';

export {
  savedProfileToLogicalOptions,
  logicalOptionsFromDraft,
  INPUT_PREFS_STORAGE_KEY,
  loadInputPreferences,
  saveInputPreferences,
  setSlotInputModePreference,
  setSavedProfileForDevice,
  getSavedProfileIdForDevice,
  resolveSavedProfileForDevice,
  type SlotPreferredMode,
  type InputPreferencesV1,
} from './inputPersistence';

export { applyDirectionCapture, isDirectionCaptureField, type DirectionCaptureField } from './directionCaptureApply';