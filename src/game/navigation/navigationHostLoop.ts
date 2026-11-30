import { getMobileHostSession } from '../input/mobile/mobileHostSession';
import { getInstalledInputRuntime } from '../input/runtime';
import type { DeviceSessionId, DeviceSnapshot } from '../input/types';
import type { PlayerSlot } from '../input/mobile/types';
import {
  clearEdgeGuardWhenNeutral,
  getNavigationContextMode,
  processNavigationInput,
  type NavigationInputSnapshot,
} from './navigationRuntime';

let installed = false;
let raf = 0;

const NAV_STICK_DEADZONE = 0.45;
const gamepadNavSuspendOwners = new Set<string>();
const prevGamepadButtons = new Map<DeviceSessionId, Set<number>>();

export function setGamepadNavigationSuspended(owner: string, suspended: boolean): void {
  if (suspended) gamepadNavSuspendOwners.add(owner);
  else gamepadNavSuspendOwners.delete(owner);
  if (gamepadNavSuspendOwners.size > 0) {
    prevGamepadButtons.clear();
  }
}

function readGamepadNavSnapshot(
  slot: 1 | 2,
  snap: DeviceSnapshot
): { nav: NavigationInputSnapshot; anyPressed: boolean } {
  const prev = prevGamepadButtons.get(snap.sessionId);
  const currentPressed = new Set<number>();
  for (let i = 0; i < snap.buttons.length; i++) {
    if (snap.buttons[i]?.pressed) currentPressed.add(i);
  }
  prevGamepadButtons.set(snap.sessionId, currentPressed);

  // On first sight of a session (or after resume), avoid misfiring the Bluetooth wake press as a menu click
  const rising = (idx: number): boolean => (prev ? currentPressed.has(idx) && !prev.has(idx) : false);

  const ax = snap.axes[0] ?? 0;
  const ay = snap.axes[1] ?? 0;
  const up = currentPressed.has(12) || ay <= -NAV_STICK_DEADZONE;
  const down = currentPressed.has(13) || ay >= NAV_STICK_DEADZONE;
  const left = currentPressed.has(14) || ax <= -NAV_STICK_DEADZONE;
  const right = currentPressed.has(15) || ax >= NAV_STICK_DEADZONE;

  const confirm = rising(0);
  const back = rising(1);
  const select = rising(8);
  const start = rising(9);

  const nav: NavigationInputSnapshot = {
    slot,
    up,
    down,
    left,
    right,
    confirm,
    back,
    select,
    start,
    openMenu: false,
  };
  const anyPressed = up || down || left || right || confirm || back || select || start;
  return { nav, anyPressed };
}

export function installNavigationHostLoop(): () => void {
  if (installed) return () => {};
  installed = true;

  const tick = (now: number) => {
    const bridge = getMobileHostSession().bridge;
    const mode = getNavigationContextMode();
    let allNeutral = true;

    for (const slot of [1, 2] as const) {
      const drained = bridge.drainNavigationInput(slot, {
        menuMode: mode.menuMode,
        allowDirectionNav: mode.allowDirectionNav,
      });
      if (!drained) continue;

      const snap: NavigationInputSnapshot = {
        slot,
        up: drained.up,
        down: drained.down,
        left: drained.left,
        right: drained.right,
        confirm: drained.confirm,
        back: drained.back,
        select: drained.select,
        start: drained.start,
        openMenu: drained.openMenu,
      };

      const heldAny = snap.up || snap.down || snap.left || snap.right;
      const edgeAny =
        snap.confirm || snap.back || snap.select || snap.start || snap.openMenu;
      if (heldAny || edgeAny) allNeutral = false;

      processNavigationInput(snap, now);

      if (drained.pauseRequest) {
        bridge.notePauseEdgeFromNavigation();
      }
    }

    if (mode.menuMode && gamepadNavSuspendOwners.size === 0) {
      const runtime = getInstalledInputRuntime();
      const sessions = runtime?.getView().registry.sessions ?? [];
      const activeIds = new Set<DeviceSessionId>();
      for (let i = 0; i < Math.min(2, sessions.length); i++) {
        const rec = sessions[i];
        if (!rec || rec.connectionState !== 'connected' || !rec.latestSnapshot) continue;
        activeIds.add(rec.sessionId);
        const slot = (i + 1) as PlayerSlot;
        const { nav, anyPressed } = readGamepadNavSnapshot(slot, rec.latestSnapshot);
        if (anyPressed) allNeutral = false;
        processNavigationInput(nav, now);
      }
      for (const id of [...prevGamepadButtons.keys()]) {
        if (!activeIds.has(id)) prevGamepadButtons.delete(id);
      }
    } else if (!mode.menuMode) {
      prevGamepadButtons.clear();
    }

    clearEdgeGuardWhenNeutral(allNeutral);
    raf = requestAnimationFrame(tick);
  };

  raf = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(raf);
    prevGamepadButtons.clear();
    gamepadNavSuspendOwners.clear();
    installed = false;
  };
}