export type NavigationContextId =
  | 'title'
  | 'character_select'
  | 'stage_select'
  | 'tournament'
  | 'settings_modal'
  | 'howto_modal'
  | 'combat'
  | 'pause_menu'
  | 'game_over'
  | 'idle';

export type NavDirection = 'up' | 'down' | 'left' | 'right';

export type NavigationAuthority = 'p1' | 'either' | 'per_slot';

export interface NavigationSurfaceHandlers {
  enabled?: boolean;
  authority?: NavigationAuthority;
  onNavigate?: (dir: NavDirection, slot: 1 | 2) => void;
  onConfirm?: (slot: 1 | 2) => void;
  onBack?: (slot: 1 | 2) => void;
  onSelect?: (slot: 1 | 2) => void;
  onStart?: (slot: 1 | 2) => void;
  onOpenMenu?: (slot: 1 | 2) => void;
}

export interface NavigationSurfaceRegistration {
  context: NavigationContextId;
  handlers: NavigationSurfaceHandlers;
}

export const NAV_REPEAT_INITIAL_DELAY_MS = 300;
export const NAV_REPEAT_INTERVAL_MS = 120;