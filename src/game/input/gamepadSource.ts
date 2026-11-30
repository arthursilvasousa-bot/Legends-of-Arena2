/** Injectable access to navigator.getGamepads() — no browser access at import time. */

export interface RawGamepadButton {
  pressed: boolean;
  value: number;
  touched?: boolean;
}

export interface RawGamepadData {
  readonly id: string;
  readonly index: number;
  readonly mapping: string;
  readonly connected: boolean;
  readonly buttons: readonly RawGamepadButton[];
  readonly axes: readonly number[];
}

export type GamepadQueryFailureReason = 'unavailable' | 'error';

export type GamepadQueryResult =
  | { readonly ok: true; readonly pads: readonly (RawGamepadData | null)[] }
  | {
      readonly ok: false;
      readonly reason: GamepadQueryFailureReason;
      readonly error: string;
      readonly pads: readonly (RawGamepadData | null)[];
    };

export interface GamepadSource {
  query(): GamepadQueryResult;
  readonly apiPresent: boolean;
}

const MAX_SLOTS = 16;

function sanitizeAxis(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < -1) return -1;
  if (value > 1) return 1;
  return value;
}

function sanitizeButtonValue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function sanitizeButton(btn: RawGamepadButton | undefined): RawGamepadButton {
  if (!btn) {
    return { pressed: false, value: 0, touched: false };
  }
  return {
    pressed: Boolean(btn.pressed),
    value: sanitizeButtonValue(btn.value),
    touched: Boolean(btn.touched),
  };
}

export function normalizeRawGamepad(pad: RawGamepadData): RawGamepadData {
  const buttons = pad.buttons.map(sanitizeButton);
  const slotIndex = Number.isFinite(pad.index) ? Math.max(0, Math.floor(pad.index)) : 0;
  const axes = pad.axes.map(sanitizeAxis);
  const mapping = pad.mapping === 'standard' ? 'standard' : pad.mapping === '' ? '' : pad.mapping;
  return {
    id: String(pad.id ?? ''),
    index: slotIndex,
    mapping,
    connected: pad.connected !== false,
    buttons,
    axes,
  };
}

export function formatGamepadDisplayName(browserId: string, index?: number | null): string {
  const raw = String(browserId ?? '').trim();
  const lower = raw.toLowerCase();
  if (!raw) {
    return typeof index === 'number' ? `Controle ${index + 1}` : 'Controle Bluetooth/USB';
  }
  if (lower.includes('054c') && lower.includes('0ce6')) return 'PS5 DualSense';
  if (lower.includes('dualsense')) return 'PS5 DualSense';
  if (lower.includes('054c') && (lower.includes('09cc') || lower.includes('05c4'))) return 'PS4 DualShock 4';
  if (lower.includes('dualshock')) return 'PS4 DualShock';
  if (lower.includes('045e') || lower.includes('xbox') || lower.includes('xinput')) {
    if (lower.includes('360')) return 'Controle Xbox 360';
    return 'Controle Xbox';
  }
  if (lower.includes('057e') && (lower.includes('2009') || lower.includes('pro controller'))) {
    return 'Switch Pro Controller';
  }
  const stripped = raw.replace(/\s*\((?:STANDARD GAMEPAD\s*)?Vendor:[^)]*\)\s*/gi, '').trim();
  return stripped || raw;
}

export function normalizeBrowserGamepad(
  entry: {
    id?: string;
    index?: number;
    mapping?: string;
    connected?: boolean;
    buttons?: readonly { pressed?: boolean; value?: number; touched?: boolean }[] | ArrayLike<{ pressed?: boolean; value?: number; touched?: boolean }>;
    axes?: readonly number[] | ArrayLike<number>;
  },
  fallbackIndex = 0
): RawGamepadData {
  const buttons: RawGamepadButton[] = [];
  const btnArr = entry.buttons ?? [];
  for (let b = 0; b < btnArr.length; b++) {
    const btn = btnArr[b];
    buttons.push({
      pressed: Boolean(btn?.pressed),
      value: typeof btn?.value === 'number' ? btn.value : 0,
      touched: Boolean(btn?.touched),
    });
  }
  const axes: number[] = [];
  const axisArr = entry.axes ?? [];
  for (let a = 0; a < axisArr.length; a++) {
    axes.push(typeof axisArr[a] === 'number' ? axisArr[a] : 0);
  }
  return normalizeRawGamepad({
    id: String(entry.id ?? ''),
    index: typeof entry.index === 'number' ? entry.index : fallbackIndex,
    mapping: String(entry.mapping ?? ''),
    connected: entry.connected !== false,
    buttons,
    axes,
  });
}

export function createBrowserGamepadSource(
  getNavigator: () => Navigator | undefined = () =>
    typeof globalThis !== 'undefined' ? globalThis.navigator : undefined
): GamepadSource {
  return {
    get apiPresent() {
      const navigatorRef = getNavigator();
      return Boolean(navigatorRef && typeof navigatorRef.getGamepads === 'function');
    },
    query(): GamepadQueryResult {
      const navigatorRef = getNavigator();
      if (!navigatorRef || typeof navigatorRef.getGamepads !== 'function') {
        return { ok: false, reason: 'unavailable', error: 'getGamepads_unavailable', pads: [] };
      }
      try {
        const raw = navigatorRef.getGamepads();
        const pads: (RawGamepadData | null)[] = [];
        const length = raw?.length ?? 0;
        for (let i = 0; i < Math.max(length, 0); i++) {
          const entry = i < length ? raw[i] : null;
          if (!entry) {
            pads.push(null);
            continue;
          }
          pads.push(normalizeBrowserGamepad(entry, i));
        }
        while (pads.length < MAX_SLOTS) {
          pads.push(null);
        }
        return { ok: true, pads };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'getGamepads_threw';
        return { ok: false, reason: 'error', error: message, pads: [] };
      }
    },
  };
}

export function createMockGamepadSource(
  initial: () => readonly (RawGamepadData | null)[],
  apiPresent = true
): GamepadSource & {
  setProvider: (fn: () => readonly (RawGamepadData | null)[]) => void;
  setApiPresent: (present: boolean) => void;
} {
  let provider = initial;
  let present = apiPresent;
  return {
    get apiPresent() {
      return present;
    },
    setApiPresent(value: boolean) {
      present = value;
    },
    setProvider(fn) {
      provider = fn;
    },
    query(): GamepadQueryResult {
      if (!present) {
        return { ok: false, reason: 'unavailable', error: 'mock_unavailable', pads: [] };
      }
      try {
        const list = provider();
        const pads: (RawGamepadData | null)[] = list.map((p) => (p ? normalizeRawGamepad(p) : null));
        while (pads.length < MAX_SLOTS) pads.push(null);
        return { ok: true, pads };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'mock_threw';
        return { ok: false, reason: 'error', error: message, pads: [] };
      }
    },
  };
}