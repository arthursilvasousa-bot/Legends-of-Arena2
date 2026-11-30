import type { CombatInputRouter } from '../game/input/combatInputRouter';
import type { GameMode } from '../game/types';
import { MobileControlSettings } from './MobileControlSettings';

export interface MobileHostPanelProps {
  mode: GameMode;
  router: CombatInputRouter | null;
  combatPaused: boolean;
  compact?: boolean;
  onControllerChange?: () => void;
}

/** Pause-menu wrapper — preserves fight integration. */
export function MobileHostPanel({ mode, router, combatPaused, compact, onControllerChange }: MobileHostPanelProps) {
  return (
    <MobileControlSettings
      mode={mode}
      router={router}
      allowAssignment={combatPaused || !router}
      compact={compact}
      onControllerChange={onControllerChange}
    />
  );
}