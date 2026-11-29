/**
 * GAME-FEAT-01E — keyboard/touch → InputState (original FightArena bindings).
 */

import { createEmptyInput } from '../combatEngine';
import type { GameMode, InputState } from '../types';

export interface TouchHeldState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  block: boolean;
  special3: boolean;
}

export interface KeyboardQueues {
  p1: Partial<InputState>;
  p2: Partial<InputState>;
}

export function buildKeyboardP1Input(
  mode: GameMode,
  heldCodes: ReadonlySet<string>,
  queue: Partial<InputState>,
  touch: TouchHeldState | null,
  includeTouch: boolean
): InputState {
  const t = includeTouch && touch ? touch : null;
  return {
    ...createEmptyInput(),
    left: heldCodes.has('KeyA') || !!t?.left,
    right: heldCodes.has('KeyD') || !!t?.right,
    up: heldCodes.has('KeyW') || !!t?.up,
    down: heldCodes.has('KeyS') || !!t?.down,
    block: heldCodes.has('KeyH') || !!t?.block,
    special3Held:
      heldCodes.has('KeyY') ||
      (mode === 'arcade' && (heldCodes.has('Digit3') || heldCodes.has('Numpad3'))) ||
      !!t?.special3,
    ...queue,
  };
}

export function buildKeyboardP2Input(heldCodes: ReadonlySet<string>, queue: Partial<InputState>): InputState {
  return {
    ...createEmptyInput(),
    left: heldCodes.has('ArrowLeft'),
    right: heldCodes.has('ArrowRight'),
    up: heldCodes.has('ArrowUp'),
    down: heldCodes.has('ArrowDown'),
    block: heldCodes.has('Digit3') || heldCodes.has('Numpad3'),
    special3Held: heldCodes.has('Digit6') || heldCodes.has('Numpad6'),
    ...queue,
  };
}

/** One-shot edges from keydown (mirrors FightArena). Returns whether the key was consumed for a player slot. */
export function applyKeyboardKeyDown(
  code: string,
  mode: GameMode,
  queues: KeyboardQueues,
  target: 1 | 2 | 'pause' | 'none'
): 'pause' | 1 | 2 | 'none' {
  if (code === 'Escape' || code === 'KeyP') return 'pause';

  if (target === 'none') return 'none';

  const q1 = queues.p1;
  const q2 = queues.p2;

  if (target === 1) {
    if (code === 'KeyF') q1.punchPressed = true;
    if (code === 'KeyG') q1.kickPressed = true;
    if (code === 'KeyE') q1.grabPressed = true;
    if (code === 'KeyR') q1.special1Pressed = true;
    if (code === 'KeyT') q1.special2Pressed = true;
    if (code === 'KeyY') q1.special3Pressed = true;
    if (code === 'KeyU') q1.special4Pressed = true;
    if (mode === 'arcade') {
      if (code === 'Digit1' || code === 'Numpad1') q1.special1Pressed = true;
      if (code === 'Digit2' || code === 'Numpad2') q1.special2Pressed = true;
      if (code === 'Digit3' || code === 'Numpad3') q1.special3Pressed = true;
      if (code === 'Digit4' || code === 'Numpad4') q1.special4Pressed = true;
    }
    return 1;
  }

  if (target === 2 && mode !== 'arcade') {
    if (code === 'Digit1' || code === 'Numpad1') q2.punchPressed = true;
    if (code === 'Digit2' || code === 'Numpad2') q2.kickPressed = true;
    if (code === 'Digit0' || code === 'Numpad0') q2.grabPressed = true;
    if (code === 'Digit4' || code === 'Numpad4') q2.special1Pressed = true;
    if (code === 'Digit5' || code === 'Numpad5') q2.special2Pressed = true;
    if (code === 'Digit6' || code === 'Numpad6') q2.special3Pressed = true;
    if (code === 'Digit7' || code === 'Numpad7') q2.special4Pressed = true;
    return 2;
  }

  return 'none';
}