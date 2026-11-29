import type { DeviceCapabilities, DeviceSnapshot, GamepadButtonSnapshot } from './types';
import type { RawGamepadData } from './gamepadSource';

export function deriveCapabilities(pad: RawGamepadData): DeviceCapabilities {
  const mapping =
    pad.mapping === 'standard' ? 'standard' : pad.mapping === '' ? '' : 'unknown';
  return {
    buttonCount: pad.buttons.length,
    axisCount: pad.axes.length,
    mapping,
  };
}

function copyButtons(buttons: readonly { pressed: boolean; value: number; touched?: boolean }[]): readonly GamepadButtonSnapshot[] {
  return Object.freeze(
    buttons.map((b) =>
      Object.freeze({
        pressed: Boolean(b.pressed),
        value: b.value,
        touched: Boolean(b.touched),
      })
    )
  );
}

function copyAxes(axes: readonly number[]): number[] {
  return axes.map((a) => a);
}

export function createDeviceSnapshot(
  sessionId: string,
  pad: RawGamepadData,
  timestampMs: number,
  snapshotGeneration: number,
  slotIndex?: number
): DeviceSnapshot {
  const capabilities = deriveCapabilities(pad);
  const browserIndex = slotIndex ?? pad.index;
  const snapshot: DeviceSnapshot = {
    sessionId,
    browserIndex,
    browserId: pad.id,
    mapping: capabilities.mapping,
    capabilities,
    buttons: copyButtons(pad.buttons),
    axes: copyAxes(pad.axes),
    timestampMs,
    snapshotGeneration,
  };
  return Object.freeze({
    ...snapshot,
    buttons: Object.freeze(snapshot.buttons) as readonly GamepadButtonSnapshot[],
    axes: Object.freeze(snapshot.axes),
    capabilities: Object.freeze({ ...snapshot.capabilities }),
  });
}