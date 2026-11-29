/** Shared visual for logical controller focus (mirrors pause menu rings). */
export const NAV_LOGICAL_FOCUS_RING =
  'ring-2 ring-cyan-300 ring-offset-2 ring-offset-[#140e1f] nav-logical-focus';

export function navFocusClass(isFocused: boolean, base = ''): string {
  return isFocused ? `${base} ${NAV_LOGICAL_FOCUS_RING}`.trim() : base;
}