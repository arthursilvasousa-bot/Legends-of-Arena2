/**
 * GAME-FEAT-01D — per-session logical input processing (no React/DOM/polling).
 *
 * Edge contract: boolean OR-merge per action until consumeEdges(). Multiple physical
 * edges of the same action between consumes collapse to a single true (not a queue).
 */

import type { DeviceSnapshot, DeviceSessionId } from './types';
import type { ControllerProfile, CustomPhysicalBindings, LogicalInputOptions } from './profiles/types';
import {
  DEFAULT_LOGICAL_INPUT_OPTIONS,
  normalizationOptionsForProfile,
  sanitizeComboOptions,
} from './profiles/types';
import {
  createNormalizerState,
  normalizePhysicalFrame,
  resetNormalizerState,
  type NormalizerSessionState,
} from './normalization';
import { directionConfigForProfile } from './directionConfig';
import {
  mapProfileInput,
  type MappedFaceInput,
  type MappedModernInput,
  type MappedSixInput,
} from './profiles/mapper';
import { ComboResolver, type ComboResolverOutput } from './comboResolver';
import { validateProfileForSnapshot } from './profiles/validation';
import { MODERN_BUTTON_MAP } from './profiles/presets';

export interface LogicalInputFrame {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  block: boolean;
  punchPressed: boolean;
  kickPressed: boolean;
  grabPressed: boolean;
  special1Pressed: boolean;
  special2Pressed: boolean;
  special3Pressed: boolean;
  special3Held: boolean;
  special4Pressed: boolean;
  pausePressed: boolean;
}

export interface LogicalInputView {
  readonly sessionId: DeviceSessionId;
  readonly profileId: string | null;
  readonly profileValid: boolean;
  readonly profileAccepted: boolean;
  readonly sessionMatched: boolean;
  readonly lastSnapshotGeneration: number;
  readonly frame: LogicalInputFrame;
}

const EMPTY_FRAME: LogicalInputFrame = Object.freeze({
  left: false,
  right: false,
  up: false,
  down: false,
  block: false,
  punchPressed: false,
  kickPressed: false,
  grabPressed: false,
  special1Pressed: false,
  special2Pressed: false,
  special3Pressed: false,
  special3Held: false,
  special4Pressed: false,
  pausePressed: false,
});

export function createEmptyLogicalFrame(): LogicalInputFrame {
  return { ...EMPTY_FRAME };
}

type Face = { rising: boolean; falling: boolean; held: boolean; pressed: boolean };

export function effectiveNormalizationForSession(
  profile: ControllerProfile,
  options: LogicalInputOptions
): ReturnType<typeof normalizationOptionsForProfile> {
  const fromProfile = normalizationOptionsForProfile(profile);
  return {
    ...fromProfile,
    deadzone: options.normalization.deadzone,
    triggerActivate: options.normalization.triggerActivate,
    triggerRelease: options.normalization.triggerRelease,
    triggerButtonIndices: fromProfile.triggerButtonIndices,
  };
}

export class LogicalInputSession {
  private readonly sessionId: DeviceSessionId;
  private options: LogicalInputOptions;
  private readonly normalizerState: NormalizerSessionState;
  private comboResolver: ComboResolver | null = null;
  private profile: ControllerProfile | null = null;
  private lastSnapshotGeneration = -1;
  private accumulated: LogicalInputFrame = createEmptyLogicalFrame();
  private sustained: Pick<LogicalInputFrame, 'left' | 'right' | 'up' | 'down' | 'block' | 'special3Held'> = {
    left: false,
    right: false,
    up: false,
    down: false,
    block: false,
    special3Held: false,
  };
  private readonly awaitingRelease = new Set<number>();
  private releaseToRearmArmed = false;

  constructor(sessionId: DeviceSessionId, options: LogicalInputOptions = DEFAULT_LOGICAL_INPUT_OPTIONS) {
    this.sessionId = sessionId;
    this.options = {
      normalization: options.normalization,
      combo: sanitizeComboOptions(options.combo),
    };
    this.normalizerState = createNormalizerState();
  }

  getSessionId(): DeviceSessionId {
    return this.sessionId;
  }

  getProfile(): ControllerProfile | null {
    return this.profile;
  }

  setProfile(profile: ControllerProfile): void {
    this.profile = profile;
    this.rebuildComboResolver();
    this.reset('profile_change');
  }

  setLogicalOptions(options: LogicalInputOptions): void {
    this.options = {
      normalization: options.normalization,
      combo: sanitizeComboOptions(options.combo),
    };
    this.rebuildComboResolver();
    this.reset('options_change');
  }

  getLogicalOptions(): LogicalInputOptions {
    return {
      normalization: { ...this.options.normalization, triggerButtonIndices: [...this.options.normalization.triggerButtonIndices] },
      combo: { ...this.options.combo },
    };
  }

  private rebuildComboResolver(): void {
    const profile = this.profile;
    this.comboResolver =
      profile?.kind === 'classic4'
        ? new ComboResolver('classic4', this.options.combo)
        : profile?.kind === 'six'
          ? new ComboResolver('six', this.options.combo)
          : null;
  }

  reset(_reason?: string): void {
    resetNormalizerState(this.normalizerState);
    this.comboResolver?.reset();
    this.clearLogicalState();
    this.awaitingRelease.clear();
    this.releaseToRearmArmed = true;
    this.lastSnapshotGeneration = -1;
  }

  private clearLogicalState(): void {
    this.accumulated = createEmptyLogicalFrame();
    this.sustained = {
      left: false,
      right: false,
      up: false,
      down: false,
      block: false,
      special3Held: false,
    };
  }

  process(snapshot: DeviceSnapshot, timestampMs: number): LogicalInputView {
    if (snapshot.sessionId !== this.sessionId) {
      return this.neutralView(snapshot.sessionId, false, false, false);
    }

    const profile = this.profile;
    if (!profile) {
      return this.neutralView(snapshot.sessionId, false, false, false);
    }

    const validation = validateProfileForSnapshot(profile, snapshot);
    const profileStructurallyValid = validation.issues.every(
      (i) => i.code !== 'invalid_index' && i.code !== 'index_out_of_range' && i.code !== 'binding_conflict'
    );
    const profileAccepted = validation.valid && profileStructurallyValid;

    if (!profileAccepted) {
      this.clearLogicalState();
      this.comboResolver?.reset();
      this.awaitingRelease.clear();
      this.releaseToRearmArmed = true;
      return this.neutralView(snapshot.sessionId, validation.valid, false, true);
    }

    const duplicateGeneration = snapshot.snapshotGeneration === this.lastSnapshotGeneration;
    this.lastSnapshotGeneration = snapshot.snapshotGeneration;

    const normOptions = effectiveNormalizationForSession(profile, this.options);
    const directionConfig = directionConfigForProfile(profile);
    const normalized = normalizePhysicalFrame(
      snapshot,
      this.normalizerState,
      normOptions,
      directionConfig
    );

    if (this.releaseToRearmArmed) {
      for (const [idx, btn] of normalized.buttons) {
        if (btn.pressed) this.awaitingRelease.add(idx);
      }
      if (
        normalized.directions.left ||
        normalized.directions.right ||
        normalized.directions.up ||
        normalized.directions.down
      ) {
        this.awaitingRelease.add(-100);
      }
      this.releaseToRearmArmed = false;
    }
    if (
      !normalized.directions.left &&
      !normalized.directions.right &&
      !normalized.directions.up &&
      !normalized.directions.down
    ) {
      this.awaitingRelease.delete(-100);
    }

    const mapped = this.applyReleaseToRearm(mapProfileInput(profile, normalized), profile);

    const dirsSuppressed = this.awaitingRelease.has(-100);
    this.sustained.left = !dirsSuppressed && normalized.directions.left;
    this.sustained.right = !dirsSuppressed && normalized.directions.right;
    this.sustained.up = !dirsSuppressed && normalized.directions.up;
    this.sustained.down = !dirsSuppressed && normalized.directions.down;

    let comboOut: ComboResolverOutput | null = null;
    if (profile.kind === 'classic4' || profile.kind === 'six') {
      comboOut = this.comboResolver!.update(mapped as MappedFaceInput | MappedSixInput, timestampMs);
    }

    this.updateSustainedHeld(profile, mapped, comboOut);

    const edgeSlice: LogicalInputFrame = createEmptyLogicalFrame();
    if (comboOut) {
      this.mergeComboEdges(edgeSlice, comboOut);
    }
    if (!duplicateGeneration) {
      this.capturePhysicalEdges(profile, mapped, edgeSlice, normalized);
    }

    this.mergeEdges(edgeSlice);

    return this.view(snapshot.sessionId, validation.valid, profileAccepted, true);
  }

  private updateSustainedHeld(
    profile: ControllerProfile,
    mapped: ReturnType<typeof mapProfileInput>,
    comboOut: ComboResolverOutput | null
  ): void {
    if (profile.kind === 'modern' && mapped.kind === 'modern') {
      const m = mapped as MappedModernInput;
      this.sustained.block = m.block.held;
      this.sustained.special3Held = m.special3.held;
      return;
    }
    if (profile.kind === 'custom' && mapped.kind === 'custom') {
      const b = mapped.buttons;
      this.sustained.block = b.get('block')?.held ?? false;
      this.sustained.special3Held = b.get('special3')?.held ?? false;
      return;
    }
    if (comboOut) {
      this.sustained.block = comboOut.blockHeld;
      this.sustained.special3Held = comboOut.special3Held;
    }
  }

  private maskAwaitingRelease(idx: number, f: Face): Face {
    if (f.falling && !f.held) this.awaitingRelease.delete(idx);
    if (this.awaitingRelease.has(idx)) {
      return { pressed: false, held: false, rising: false, falling: f.falling };
    }
    return f;
  }

  private applyReleaseToRearm(
    mapped: ReturnType<typeof mapProfileInput>,
    profile: ControllerProfile
  ): ReturnType<typeof mapProfileInput> {
    if (this.awaitingRelease.size === 0) return mapped;
    if (mapped.kind === 'modern') {
      const m = MODERN_BUTTON_MAP;
      return {
        ...mapped,
        punch: this.maskAwaitingRelease(m.punch, mapped.punch),
        kick: this.maskAwaitingRelease(m.kick, mapped.kick),
        grab: this.maskAwaitingRelease(m.grab, mapped.grab),
        block: this.maskAwaitingRelease(m.block, mapped.block),
        special1: this.maskAwaitingRelease(m.special1, mapped.special1),
        special2: this.maskAwaitingRelease(m.special2, mapped.special2),
        special3: this.maskAwaitingRelease(m.special3, mapped.special3),
        special4: this.maskAwaitingRelease(m.special4, mapped.special4),
        pause: this.maskAwaitingRelease(m.pause, mapped.pause),
        select: this.maskAwaitingRelease(m.select, mapped.select),
      };
    }
    if (mapped.kind === 'classic4' && profile.kind === 'classic4') {
      const b = profile.bindings;
      return {
        ...mapped,
        a: this.maskAwaitingRelease(b.a, mapped.a),
        b: this.maskAwaitingRelease(b.b, mapped.b),
        c: this.maskAwaitingRelease(b.c, mapped.c),
        d: this.maskAwaitingRelease(b.d, mapped.d),
      };
    }
    if (mapped.kind === 'six' && profile.kind === 'six') {
      const b = profile.bindings;
      return {
        ...mapped,
        b1: this.maskAwaitingRelease(b.b1, mapped.b1),
        b2: this.maskAwaitingRelease(b.b2, mapped.b2),
        b3: this.maskAwaitingRelease(b.b3, mapped.b3),
        b4: this.maskAwaitingRelease(b.b4, mapped.b4),
        b5: this.maskAwaitingRelease(b.b5, mapped.b5),
        b6: this.maskAwaitingRelease(b.b6, mapped.b6),
      };
    }
    if (mapped.kind === 'custom' && profile.kind === 'custom') {
      const bindings = profile.bindings;
      const buttons = new Map(mapped.buttons);
      const filterKey = (key: keyof CustomPhysicalBindings) => {
        const idx = bindings[key];
        if (typeof idx !== 'number') return;
        const face = buttons.get(key);
        if (face) buttons.set(key, this.maskAwaitingRelease(idx, face));
      };
      for (const key of [
        'punch',
        'kick',
        'grab',
        'block',
        'special1',
        'special2',
        'special3',
        'special4',
        'pause',
        'select',
      ] as const) {
        filterKey(key);
      }
      return { ...mapped, buttons };
    }
    return mapped;
  }

  private capturePhysicalEdges(
    profile: ControllerProfile,
    mapped: ReturnType<typeof mapProfileInput>,
    edgeSlice: LogicalInputFrame,
    normalized: ReturnType<typeof normalizePhysicalFrame>
  ): void {
    if (profile.kind === 'modern' && mapped.kind === 'modern') {
      const m = mapped;
      edgeSlice.punchPressed = m.punch.rising;
      edgeSlice.kickPressed = m.kick.rising;
      edgeSlice.grabPressed = m.grab.rising;
      edgeSlice.special1Pressed = m.special1.rising;
      edgeSlice.special2Pressed = m.special2.rising;
      edgeSlice.special3Pressed = m.special3.rising;
      edgeSlice.special4Pressed = m.special4.rising;
      edgeSlice.pausePressed = m.pause.rising;
      return;
    }
    if (profile.kind === 'custom' && mapped.kind === 'custom') {
      const b = mapped.buttons;
      edgeSlice.punchPressed = b.get('punch')?.rising ?? false;
      edgeSlice.kickPressed = b.get('kick')?.rising ?? false;
      edgeSlice.grabPressed = b.get('grab')?.rising ?? false;
      edgeSlice.special1Pressed = b.get('special1')?.rising ?? false;
      edgeSlice.special2Pressed = b.get('special2')?.rising ?? false;
      const s3 = b.get('special3');
      edgeSlice.special3Pressed = s3?.rising ?? false;
      edgeSlice.special4Pressed = b.get('special4')?.rising ?? false;
      edgeSlice.pausePressed = b.get('pause')?.rising ?? false;
      return;
    }
    const pauseIdx =
      profile.kind === 'classic4' || profile.kind === 'six'
        ? profile.bindings.start
        : profile.kind === 'custom'
          ? profile.bindings.pause
          : undefined;
    if (pauseIdx !== undefined && !this.awaitingRelease.has(pauseIdx)) {
      const btn = normalized.buttons.get(pauseIdx);
      if (btn?.rising) edgeSlice.pausePressed = true;
    }
  }

  private mergeComboEdges(edgeSlice: LogicalInputFrame, combo: ComboResolverOutput): void {
    edgeSlice.punchPressed = edgeSlice.punchPressed || combo.punchPressed;
    edgeSlice.kickPressed = edgeSlice.kickPressed || combo.kickPressed;
    edgeSlice.grabPressed = edgeSlice.grabPressed || combo.grabPressed;
    edgeSlice.special1Pressed = edgeSlice.special1Pressed || combo.special1Pressed;
    edgeSlice.special2Pressed = edgeSlice.special2Pressed || combo.special2Pressed;
    edgeSlice.special3Pressed = edgeSlice.special3Pressed || combo.special3Pressed;
    edgeSlice.special4Pressed = edgeSlice.special4Pressed || combo.special4Pressed;
  }

  private mergeEdges(edge: LogicalInputFrame): void {
    this.accumulated = {
      ...this.accumulated,
      punchPressed: this.accumulated.punchPressed || edge.punchPressed,
      kickPressed: this.accumulated.kickPressed || edge.kickPressed,
      grabPressed: this.accumulated.grabPressed || edge.grabPressed,
      special1Pressed: this.accumulated.special1Pressed || edge.special1Pressed,
      special2Pressed: this.accumulated.special2Pressed || edge.special2Pressed,
      special3Pressed: this.accumulated.special3Pressed || edge.special3Pressed,
      special4Pressed: this.accumulated.special4Pressed || edge.special4Pressed,
      pausePressed: this.accumulated.pausePressed || edge.pausePressed,
    };
  }

  peek(): LogicalInputFrame {
    return this.buildFrame();
  }

  consumeEdges(): LogicalInputFrame {
    const frame = this.buildFrame();
    this.accumulated = createEmptyLogicalFrame();
    return frame;
  }

  private buildFrame(): LogicalInputFrame {
    return Object.freeze({
      ...this.sustained,
      punchPressed: this.accumulated.punchPressed,
      kickPressed: this.accumulated.kickPressed,
      grabPressed: this.accumulated.grabPressed,
      special1Pressed: this.accumulated.special1Pressed,
      special2Pressed: this.accumulated.special2Pressed,
      special3Pressed: this.accumulated.special3Pressed,
      special4Pressed: this.accumulated.special4Pressed,
      pausePressed: this.accumulated.pausePressed,
    });
  }

  private neutralView(
    sessionId: DeviceSessionId,
    profileValid: boolean,
    profileAccepted: boolean,
    sessionMatched: boolean
  ): LogicalInputView {
    return Object.freeze({
      sessionId,
      profileId: this.profile?.id ?? null,
      profileValid,
      profileAccepted,
      sessionMatched,
      lastSnapshotGeneration: this.lastSnapshotGeneration,
      frame: createEmptyLogicalFrame(),
    });
  }

  private view(
    sessionId: DeviceSessionId,
    profileValid: boolean,
    profileAccepted: boolean,
    sessionMatched: boolean
  ): LogicalInputView {
    return Object.freeze({
      sessionId,
      profileId: this.profile?.id ?? null,
      profileValid,
      profileAccepted,
      sessionMatched,
      lastSnapshotGeneration: this.lastSnapshotGeneration,
      frame: this.buildFrame(),
    });
  }
}

export class LogicalInputAdapter {
  private readonly sessions = new Map<DeviceSessionId, LogicalInputSession>();
  private readonly defaultOptions: LogicalInputOptions;

  constructor(options: LogicalInputOptions = DEFAULT_LOGICAL_INPUT_OPTIONS) {
    this.defaultOptions = {
      normalization: options.normalization,
      combo: sanitizeComboOptions(options.combo),
    };
  }

  getOrCreateSession(sessionId: DeviceSessionId): LogicalInputSession {
    let session = this.sessions.get(sessionId);
    if (!session) {
      session = new LogicalInputSession(sessionId, this.defaultOptions);
      this.sessions.set(sessionId, session);
    }
    return session;
  }

  removeSession(sessionId: DeviceSessionId): void {
    this.sessions.delete(sessionId);
  }

  resetSession(sessionId: DeviceSessionId, reason?: string): void {
    this.sessions.get(sessionId)?.reset(reason);
  }

  configureSession(
    sessionId: DeviceSessionId,
    profile: ControllerProfile,
    options: LogicalInputOptions
  ): void {
    const session = this.getOrCreateSession(sessionId);
    session.setLogicalOptions(options);
    session.setProfile(profile);
  }

  resetAll(reason?: string): void {
    for (const session of this.sessions.values()) {
      session.reset(reason);
    }
  }
}