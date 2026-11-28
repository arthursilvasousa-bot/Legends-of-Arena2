/** GAME-FEAT-01C — minimal device contracts (no combat bindings). */

export type DeviceKind = 'gamepad';
export type DeviceSessionId = string;

export type GamepadMappingKind = '' | 'standard' | 'unknown';

export type DeviceConnectionState = 'connected' | 'disconnected';

export type GamepadApiStatus = 'available' | 'unavailable' | 'error';

export interface DeviceCapabilities {
  readonly buttonCount: number;
  readonly axisCount: number;
  readonly mapping: GamepadMappingKind;
}

export interface GamepadButtonSnapshot {
  readonly pressed: boolean;
  readonly value: number;
  readonly touched: boolean;
}

export interface DeviceSnapshot {
  readonly sessionId: DeviceSessionId;
  readonly browserIndex: number;
  readonly browserId: string;
  readonly mapping: GamepadMappingKind;
  readonly capabilities: DeviceCapabilities;
  readonly buttons: readonly GamepadButtonSnapshot[];
  readonly axes: readonly number[];
  readonly timestampMs: number;
  readonly snapshotGeneration: number;
}

export interface DeviceSessionRecord {
  readonly sessionId: DeviceSessionId;
  readonly browserId: string;
  readonly kind: DeviceKind;
  readonly connectionState: DeviceConnectionState;
  readonly browserIndex: number | null;
  readonly capabilities: DeviceCapabilities;
  readonly mapping: GamepadMappingKind;
  readonly connectedAtMs: number;
  readonly disconnectedAtMs: number | null;
  readonly latestSnapshot: DeviceSnapshot | null;
  readonly latestSnapshotGeneration: number;
}

export interface DeviceRegistryView {
  readonly apiStatus: GamepadApiStatus;
  readonly lastQueryMs: number;
  readonly lastError: string | null;
  readonly connectedCount: number;
  readonly sessions: readonly DeviceSessionRecord[];
  readonly generation: number;
}

export type PollingMode = 'idle' | 'active';

export interface InputRuntimeView {
  readonly running: boolean;
  readonly pollingMode: PollingMode;
  readonly registry: DeviceRegistryView;
  readonly snapshotEpoch: number;
}