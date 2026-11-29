import { getMobileHostSession } from '../input/mobile/mobileHostSession';
import type { PlayerSlot } from '../input/mobile/types';
import {
  clearEdgeGuardWhenNeutral,
  getNavigationContextMode,
  processNavigationInput,
  type NavigationInputSnapshot,
} from './navigationRuntime';

let installed = false;
let raf = 0;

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

    clearEdgeGuardWhenNeutral(allNeutral);
    raf = requestAnimationFrame(tick);
  };

  raf = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(raf);
    installed = false;
  };
}