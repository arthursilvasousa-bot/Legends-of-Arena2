import type {
  NavigationAuthority,
  NavigationContextId,
  NavigationSurfaceHandlers,
  NavDirection,
} from './types';
import { createDirectionRepeatState, tickDirectionRepeat } from './directionRepeat';

export interface NavigationInputSnapshot {
  slot: 1 | 2;
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  confirm: boolean;
  back: boolean;
  select: boolean;
  start: boolean;
  openMenu: boolean;
}

export interface NavigationContextMode {
  /** When true, A/B map to confirm/back; punch/kick edges are cleared with nav. */
  menuMode: boolean;
  /** Directions contribute to navigation (not combat movement). */
  allowDirectionNav: boolean;
}

const CONTEXT_MODES: Record<NavigationContextId, NavigationContextMode> = {
  title: { menuMode: true, allowDirectionNav: true },
  character_select: { menuMode: true, allowDirectionNav: true },
  stage_select: { menuMode: true, allowDirectionNav: true },
  tournament: { menuMode: true, allowDirectionNav: true },
  settings_modal: { menuMode: true, allowDirectionNav: true },
  howto_modal: { menuMode: true, allowDirectionNav: true },
  combat: { menuMode: false, allowDirectionNav: false },
  pause_menu: { menuMode: true, allowDirectionNav: true },
  game_over: { menuMode: true, allowDirectionNav: true },
  idle: { menuMode: false, allowDirectionNav: false },
};

let activeContext: NavigationContextId = 'idle';
let surface: NavigationSurfaceHandlers | null = null;
const repeatBySlot: Record<1 | 2, ReturnType<typeof createDirectionRepeatState>> = {
  1: createDirectionRepeatState(),
  2: createDirectionRepeatState(),
};

let edgeGuardUntilRelease = false;

export function setNavigationContext(next: NavigationContextId): void {
  if (next === activeContext) return;
  activeContext = next;
  repeatBySlot[1] = createDirectionRepeatState();
  repeatBySlot[2] = createDirectionRepeatState();
  edgeGuardUntilRelease = true;
}

export function getNavigationContext(): NavigationContextId {
  return activeContext;
}

export function registerNavigationSurface(handlers: NavigationSurfaceHandlers | null): void {
  surface = handlers;
}

export function clearEdgeGuardWhenNeutral(allNeutral: boolean): void {
  if (edgeGuardUntilRelease && allNeutral) {
    edgeGuardUntilRelease = false;
  }
}

function pickHeldDirection(snap: Pick<NavigationInputSnapshot, 'up' | 'down' | 'left' | 'right'>): NavDirection | null {
  if (snap.up) return 'up';
  if (snap.down) return 'down';
  if (snap.left) return 'left';
  if (snap.right) return 'right';
  return null;
}

function slotMayAct(slot: 1 | 2, authority: NavigationAuthority): boolean {
  if (authority === 'per_slot' || authority === 'either') return true;
  return slot === 1;
}

export function processNavigationInput(snap: NavigationInputSnapshot, nowMs: number): boolean {
  const mode = CONTEXT_MODES[activeContext];
  const handlers = surface;
  if (!handlers || handlers.enabled === false || activeContext === 'idle') {
    return false;
  }

  const authority = handlers.authority ?? 'p1';
  if (!slotMayAct(snap.slot, authority)) {
    return false;
  }

  let acted = false;

  if (mode.allowDirectionNav && handlers.onNavigate) {
    const dir = pickHeldDirection(snap);
    const repeat = repeatBySlot[snap.slot];
    if (tickDirectionRepeat(repeat, dir, nowMs)) {
      if (!edgeGuardUntilRelease) {
        handlers.onNavigate(dir!, snap.slot);
        acted = true;
      }
    }
  }

  if (edgeGuardUntilRelease) {
    const anyEdge =
      snap.confirm || snap.back || snap.select || snap.start || snap.openMenu;
    const anyHeld = snap.up || snap.down || snap.left || snap.right;
    if (!anyEdge && !anyHeld) {
      edgeGuardUntilRelease = false;
    }
    if (edgeGuardUntilRelease) return acted;
  }

  if (snap.openMenu && handlers.onOpenMenu) {
    handlers.onOpenMenu(snap.slot);
    acted = true;
  } else if (snap.start && handlers.onStart) {
    handlers.onStart(snap.slot);
    acted = true;
  } else if (snap.select && handlers.onSelect) {
    handlers.onSelect(snap.slot);
    acted = true;
  } else if (snap.confirm && handlers.onConfirm) {
    handlers.onConfirm(snap.slot);
    acted = true;
  } else if (snap.back && handlers.onBack) {
    handlers.onBack(snap.slot);
    acted = true;
  }

  return acted;
}

export function getNavigationContextMode(): NavigationContextMode {
  return CONTEXT_MODES[activeContext];
}