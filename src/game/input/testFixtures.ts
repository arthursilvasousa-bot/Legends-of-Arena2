import { createDeviceSnapshot } from './snapshot';
import { DEFAULT_AXIS_DIRECTION_BINDINGS } from './profiles/presets';
import { normalizeRawGamepad, type RawGamepadData } from './gamepadSource';
import type { DeviceSnapshot } from './types';

export function makeSnapshot(
  overrides: Partial<{
    sessionId: string;
    buttons: { pressed?: boolean; value?: number; touched?: boolean }[];
    axes: number[];
    mapping: '' | 'standard' | 'unknown';
    generation: number;
    timestampMs: number;
  }> = {}
): DeviceSnapshot {
  const buttons = (overrides.buttons ?? []).map((b) => ({
    pressed: b.pressed ?? false,
    value: b.value ?? (b.pressed ? 1 : 0),
    touched: b.touched ?? false,
  }));
  const raw: RawGamepadData = normalizeRawGamepad({
    id: 'test-pad',
    index: 0,
    mapping: overrides.mapping ?? 'standard',
    connected: true,
    buttons,
    axes: overrides.axes ?? [0, 0],
  });
  const gen = overrides.generation ?? 1;
  return createDeviceSnapshot(
    overrides.sessionId ?? 'sess-test',
    raw,
    overrides.timestampMs ?? 0,
    gen,
    0
  );
}

export { DEFAULT_AXIS_DIRECTION_BINDINGS };

export function padButtons(
  count: number,
  pressedIndices: number[] = [],
  values?: Map<number, number>,
  sessionId = 'sess-test',
  generation = 1
): DeviceSnapshot {
  const buttons = Array.from({ length: count }, (_, i) => {
    const value = values?.get(i) ?? (pressedIndices.includes(i) ? 1 : 0);
    return {
      pressed: pressedIndices.includes(i) || (values?.get(i) ?? 0) >= 0.55,
      value,
      touched: false,
    };
  });
  return makeSnapshot({ buttons, sessionId, generation });
}