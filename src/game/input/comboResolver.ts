/**
 * GAME-FEAT-01D — temporal combo resolution (deterministic, monotonic timestamps).
 *
 * Ambiguity rule: when three or more face buttons are held and multiple combos
 * could apply, specials are suppressed (conservative; no duplicate specials).
 */

import type { ComboResolverOptions } from './profiles/types';
import type { MappedFaceInput, MappedSixInput } from './profiles/mapper';

export interface ComboResolverEdges {
  readonly punchPressed: boolean;
  readonly kickPressed: boolean;
  readonly grabPressed: boolean;
  readonly blockPressed: boolean;
  readonly special1Pressed: boolean;
  readonly special2Pressed: boolean;
  readonly special3Pressed: boolean;
  readonly special4Pressed: boolean;
}

export interface ComboResolverHeld {
  readonly special3Held: boolean;
  readonly blockHeld: boolean;
}

export interface ComboResolverOutput extends ComboResolverEdges, ComboResolverHeld {}

interface ComboDef {
  readonly special: 'special1' | 'special2' | 'special3' | 'special4';
  readonly a: string;
  readonly b: string;
  readonly sustained: boolean;
}

const CLASSIC4_COMBOS: readonly ComboDef[] = [
  { special: 'special1', a: 'a', b: 'b', sustained: false },
  { special: 'special2', a: 'a', b: 'c', sustained: false },
  { special: 'special3', a: 'b', b: 'd', sustained: true },
  { special: 'special4', a: 'c', b: 'd', sustained: false },
];

const SIX_COMBOS: readonly ComboDef[] = [
  { special: 'special3', a: 'b5', b: 'b1', sustained: true },
  { special: 'special4', a: 'b6', b: 'b2', sustained: false },
];

const EMPTY_EDGES: ComboResolverEdges = Object.freeze({
  punchPressed: false,
  kickPressed: false,
  grabPressed: false,
  blockPressed: false,
  special1Pressed: false,
  special2Pressed: false,
  special3Pressed: false,
  special4Pressed: false,
});

function clampWindow(ms: number): number {
  if (ms < 40) return 40;
  if (ms > 150) return 150;
  return ms;
}

function heldIdsClassic4(input: MappedFaceInput): string[] {
  const out: string[] = [];
  if (input.a.held) out.push('a');
  if (input.b.held) out.push('b');
  if (input.c.held) out.push('c');
  if (input.d.held) out.push('d');
  return out;
}

function heldIdsSix(input: MappedSixInput): string[] {
  const out: string[] = [];
  if (input.b1.held) out.push('b1');
  if (input.b2.held) out.push('b2');
  if (input.b3.held) out.push('b3');
  if (input.b4.held) out.push('b4');
  if (input.b5.held) out.push('b5');
  if (input.b6.held) out.push('b6');
  return out;
}

function getHeld(input: MappedFaceInput | MappedSixInput, id: string): boolean {
  if (input.kind === 'classic4') {
    return input[id as 'a' | 'b' | 'c' | 'd'].held;
  }
  return input[id as 'b1' | 'b2' | 'b3' | 'b4' | 'b5' | 'b6'].held;
}

function getRising(input: MappedFaceInput | MappedSixInput, id: string): boolean {
  if (input.kind === 'classic4') {
    return input[id as 'a' | 'b' | 'c' | 'd'].rising;
  }
  return input[id as 'b1' | 'b2' | 'b3' | 'b4' | 'b5' | 'b6'].rising;
}

function getFalling(input: MappedFaceInput | MappedSixInput, id: string): boolean {
  if (input.kind === 'classic4') {
    return input[id as 'a' | 'b' | 'c' | 'd'].falling;
  }
  return input[id as 'b1' | 'b2' | 'b3' | 'b4' | 'b5' | 'b6'].falling;
}

export class ComboResolver {
  private readonly comboWindowMs: number;
  private readonly combos: readonly ComboDef[];
  private readonly mode: 'classic4' | 'six';
  private readonly ambiguous = new Set<string>();
  private readonly pressStartMs = new Map<string, number>();
  private readonly rearmRequired = new Set<string>();
  private readonly pendingIndividualDeadline = new Map<string, number>();
  private special3Held = false;
  private special3EdgeEmittedWhileHeld = false;
  private readonly temporalLatch = new Set<string>();
  private sustainedComboLatch: string | null = null;
  private readonly individualEmitted = new Set<string>();
  private blockIndividualActive = false;

  constructor(mode: 'classic4' | 'six', options: ComboResolverOptions) {
    this.mode = mode;
    this.comboWindowMs = clampWindow(options.comboWindowMs);
    this.combos = mode === 'classic4' ? CLASSIC4_COMBOS : SIX_COMBOS;
    if (mode === 'classic4') {
      this.ambiguous = new Set(['a', 'b', 'c', 'd']);
    } else {
      this.ambiguous = new Set(['b1', 'b2', 'b5', 'b6']);
    }
  }

  reset(): void {
    this.pressStartMs.clear();
    this.rearmRequired.clear();
    this.pendingIndividualDeadline.clear();
    this.special3Held = false;
    this.special3EdgeEmittedWhileHeld = false;
    this.temporalLatch.clear();
    this.sustainedComboLatch = null;
    this.individualEmitted.clear();
    this.blockIndividualActive = false;
  }

  private individualFor(id: string): keyof ComboResolverEdges | null {
    if (this.mode === 'classic4') {
      if (id === 'a') return 'punchPressed';
      if (id === 'b') return 'kickPressed';
      if (id === 'c') return 'grabPressed';
    return null;
    }
    if (id === 'b1') return 'punchPressed';
    if (id === 'b2') return 'kickPressed';
    if (id === 'b3') return 'grabPressed';
    if (id === 'b4') return null;
    if (id === 'b5') return 'special1Pressed';
    if (id === 'b6') return 'special2Pressed';
    return null;
  }

  private overlapWithinWindow(aMs: number, bMs: number): boolean {
    return Math.abs(aMs - bMs) <= this.comboWindowMs;
  }

  private matchingCombos(
    input: MappedFaceInput | MappedSixInput,
    held: string[],
    sustained: boolean
  ): ComboDef[] {
    const matches: ComboDef[] = [];
    for (const combo of this.combos) {
      if (!held.includes(combo.a) || !held.includes(combo.b)) continue;
      const aMs = this.pressStartMs.get(combo.a);
      const bMs = this.pressStartMs.get(combo.b);
      if (aMs === undefined || bMs === undefined) continue;
      if (!this.overlapWithinWindow(aMs, bMs)) continue;
      if (this.individualEmitted.has(combo.a) || this.individualEmitted.has(combo.b)) continue;
      const blockedByRearm = this.rearmRequired.has(combo.a) || this.rearmRequired.has(combo.b);
      if (combo.sustained) {
        if (
          this.sustainedComboLatch === combo.special &&
          getHeld(input, combo.a) &&
          getHeld(input, combo.b)
        ) {
          matches.push(combo);
          continue;
        }
        if (blockedByRearm) continue;
      } else if (blockedByRearm) {
        continue;
      }
      matches.push(combo);
    }
    return matches;
  }

  private registerRising(id: string, timestampMs: number): void {
    if (this.rearmRequired.has(id)) return;
    this.pressStartMs.set(id, timestampMs);
    if (this.ambiguous.has(id)) {
      this.pendingIndividualDeadline.set(id, timestampMs + this.comboWindowMs);
    }
  }

  update(input: MappedFaceInput | MappedSixInput, timestampMs: number): ComboResolverOutput {
    const edges = {
      punchPressed: false,
      kickPressed: false,
      grabPressed: false,
      blockPressed: false,
      special1Pressed: false,
      special2Pressed: false,
      special3Pressed: false,
      special4Pressed: false,
    };
    const ids =
      input.kind === 'classic4'
        ? (['a', 'b', 'c', 'd'] as const)
        : (['b1', 'b2', 'b3', 'b4', 'b5', 'b6'] as const);

    for (const id of ids) {
      if (getFalling(input, id) && !getHeld(input, id)) {
        this.rearmRequired.delete(id);
        this.individualEmitted.delete(id);
        for (const combo of this.combos) {
          if (combo.a === id || combo.b === id) {
            if (!combo.sustained) this.temporalLatch.delete(combo.special);
            if (
              combo.sustained &&
              (combo.a === id || combo.b === id) &&
              this.sustainedComboLatch === combo.special
            ) {
              this.sustainedComboLatch = null;
              this.special3EdgeEmittedWhileHeld = false;
              this.rearmRequired.add(combo.a);
              this.rearmRequired.add(combo.b);
            }
          }
        }
      }
      if (getRising(input, id)) {
        this.registerRising(id, timestampMs);
      }
    }

    const heldList = input.kind === 'classic4' ? heldIdsClassic4(input) : heldIdsSix(input);
    const temporalMatches = this.matchingCombos(input, heldList, false).filter((c) => !c.sustained);
    const sustainedMatches = this.matchingCombos(input, heldList, true).filter((c) => c.sustained);

    let suppressSpecials = false;
    if (heldList.length >= 3 && temporalMatches.length + sustainedMatches.length > 1) {
      suppressSpecials = true;
    } else if (temporalMatches.length > 1) {
      suppressSpecials = true;
    }

    if (!suppressSpecials && this.sustainedComboLatch === null) {
      for (const combo of temporalMatches) {
        if (this.temporalLatch.has(combo.special)) continue;
        edges[`${combo.special}Pressed`] = true;
        this.temporalLatch.add(combo.special);
        this.rearmRequired.add(combo.a);
        this.rearmRequired.add(combo.b);
        this.individualEmitted.delete(combo.a);
        this.individualEmitted.delete(combo.b);
        this.pendingIndividualDeadline.delete(combo.a);
        this.pendingIndividualDeadline.delete(combo.b);
        if (combo.a === 'd' || combo.b === 'd') edges.blockPressed = false;
        if (combo.a === 'c' || combo.b === 'c') edges.grabPressed = false;
        if (combo.a === 'b' || combo.b === 'b') edges.kickPressed = false;
        if (combo.a === 'a' || combo.b === 'a') edges.punchPressed = false;
        if (combo.a === 'b4' || combo.b === 'b4') edges.blockPressed = false;
        if (combo.a === 'b3' || combo.b === 'b3') edges.grabPressed = false;
        if (combo.a === 'b2' || combo.b === 'b2') edges.kickPressed = false;
        if (combo.a === 'b1' || combo.b === 'b1') edges.punchPressed = false;
        if (combo.a === 'b5' || combo.b === 'b5') edges.special1Pressed = false;
        if (combo.a === 'b6' || combo.b === 'b6') edges.special2Pressed = false;
      }
    }

    let special3Held = false;
    let special3Pressed = false;
    if (!suppressSpecials && sustainedMatches.length === 1) {
      const combo = sustainedMatches[0]!;
      const bothHeld = getHeld(input, combo.a) && getHeld(input, combo.b);
      if (bothHeld) {
        special3Held = true;
        if (!this.special3Held) {
          special3Pressed = true;
          this.special3EdgeEmittedWhileHeld = true;
          this.sustainedComboLatch = combo.special;
          this.rearmRequired.add(combo.a);
          this.rearmRequired.add(combo.b);
          this.pendingIndividualDeadline.delete(combo.a);
          this.pendingIndividualDeadline.delete(combo.b);
          this.individualEmitted.delete(combo.a);
          this.individualEmitted.delete(combo.b);
        } else if (!this.special3EdgeEmittedWhileHeld) {
          special3Pressed = true;
          this.special3EdgeEmittedWhileHeld = true;
        }
      }
    }
    if (!special3Held) {
      this.special3EdgeEmittedWhileHeld = false;
    }
    this.special3Held = special3Held;
    edges.special3Pressed = special3Pressed;

    if (this.mode === 'classic4') {
      const dHeld = getHeld(input, 'd');
      if (getFalling(input, 'd') && !dHeld) {
        this.blockIndividualActive = false;
      }
      const dDeadline = this.pendingIndividualDeadline.get('d');
      if (
        dHeld &&
        dDeadline !== undefined &&
        timestampMs >= dDeadline &&
        !this.individualEmitted.has('d')
      ) {
        const dComboRisk = this.combos.some((c) => {
          if (c.a !== 'd' && c.b !== 'd') return false;
          const other = c.a === 'd' ? c.b : c.a;
          const otherMs = this.pressStartMs.get(other);
          const selfMs = this.pressStartMs.get('d');
          if (otherMs === undefined || selfMs === undefined) return false;
          return getHeld(input, other) && this.overlapWithinWindow(selfMs, otherMs);
        });
        if (!dComboRisk) {
          this.blockIndividualActive = true;
          this.individualEmitted.add('d');
          this.pendingIndividualDeadline.delete('d');
        }
      }
    }

    for (const id of ids) {
      if (this.rearmRequired.has(id)) continue;

      const deadline = this.pendingIndividualDeadline.get(id);
      const action = this.individualFor(id);
      if (!action) continue;

      if (!this.ambiguous.has(id)) {
        if (getRising(input, id)) edges[action] = true;
        continue;
      }

      if (edges.special1Pressed || edges.special2Pressed || edges.special3Pressed || edges.special4Pressed) {
        continue;
      }

      const consumedByCombo =
        (action === 'punchPressed' && (edges.special1Pressed || edges.special3Pressed)) ||
        (action === 'kickPressed' && (edges.special2Pressed || edges.special3Pressed || edges.special4Pressed)) ||
        (action === 'grabPressed' && (edges.special2Pressed || edges.special4Pressed)) ||
        (action === 'blockPressed' && (edges.special3Pressed || edges.special4Pressed)) ||
        (action === 'special1Pressed' && edges.special3Pressed) ||
        (action === 'special2Pressed' && edges.special4Pressed);

      if (consumedByCombo) continue;

      const stillHeld = getHeld(input, id);
      const deadlineReached = deadline !== undefined && timestampMs >= deadline;
      const releasedEarly = deadline !== undefined && !stillHeld && getFalling(input, id);

      if (deadlineReached || releasedEarly) {
        const otherHeldForCombo = this.combos.some((c) => {
          if (c.a !== id && c.b !== id) return false;
          const other = c.a === id ? c.b : c.a;
          const otherMs = this.pressStartMs.get(other);
          const selfMs = this.pressStartMs.get(id);
          if (otherMs === undefined || selfMs === undefined) return false;
          return getHeld(input, other) && this.overlapWithinWindow(selfMs, otherMs);
        });
        const comboAlreadyFired = this.combos.some(
          (c) =>
            (c.a === id || c.b === id) &&
            this.temporalLatch.has(c.special)
        );
        if (!otherHeldForCombo && !comboAlreadyFired) {
          edges[action] = true;
          this.individualEmitted.add(id);
          this.pendingIndividualDeadline.delete(id);
        }
      }

      if (releasedEarly && !stillHeld) {
        this.pendingIndividualDeadline.delete(id);
      }

    }

    for (const id of ids) {
      if (!getHeld(input, id)) {
        this.pressStartMs.delete(id);
      }
    }

    let blockHeld = false;
    if (this.mode === 'classic4') {
      const dHeld = getHeld(input, 'd');
      const bHeld = getHeld(input, 'b');
      const cHeld = getHeld(input, 'c');
      const dPending = this.pendingIndividualDeadline.get('d');
      const withinAmbiguity = dPending !== undefined && timestampMs < dPending;
      const comboBlocksD =
        (special3Held && bHeld && dHeld) ||
        this.rearmRequired.has('d') ||
        (this.temporalLatch.has('special4') && cHeld && dHeld) ||
        withinAmbiguity ||
        (dHeld && bHeld && withinAmbiguity) ||
        (dHeld && cHeld && withinAmbiguity);
      blockHeld = dHeld && this.blockIndividualActive && !comboBlocksD;
    } else {
      const b4Held = getHeld(input, 'b4');
      blockHeld = b4Held && !this.rearmRequired.has('b4');
    }

    return Object.freeze({
      ...edges,
      special3Held,
      blockHeld,
    });
  }
}