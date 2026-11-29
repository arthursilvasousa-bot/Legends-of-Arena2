/**
 * GAME-FEAT-01E — routes physical/logical input to per-player InputState for combat.
 */

import { createEmptyInput } from '../combatEngine';
import type { GameMode, InputState } from '../types';
import type { ControllerProfile, LogicalInputOptions } from './profiles/types';
import { DEFAULT_LOGICAL_INPUT_OPTIONS } from './profiles/types';
import { MODERN_PROFILE } from './profiles/presets';
import { recommendModernProfile, validateProfileForSnapshot } from './profiles/validation';
import type { DeviceRegistryView, DeviceSessionId, DeviceSessionRecord } from './types';
import type { InputRuntimePublication } from './runtime';
import type { InputRuntime } from './runtime';
import { LogicalInputAdapter, type LogicalInputFrame } from './logicalInput';
import {
  buildKeyboardP1Input,
  buildKeyboardP2Input,
  type KeyboardQueues,
  type TouchHeldState,
} from './keyboardCombatInput';

export type PlayerSlot = 1 | 2;
export type CombatInputSource = 'keyboard' | 'gamepad';

export interface SlotAssignment {
  source: CombatInputSource;
  sessionId: DeviceSessionId | null;
  profile: ControllerProfile | null;
}

export interface PendingGamepadAssignment {
  slot: PlayerSlot;
  sessionId: DeviceSessionId;
  profile: ControllerProfile;
  logicalOptions: LogicalInputOptions;
}

export interface SlotRecoveryPending {
  slot: PlayerSlot;
  sessionId: DeviceSessionId;
  message: string;
}

export interface CombatInputRouterPublicView {
  p1: SlotAssignment;
  p2: SlotAssignment;
  recoveryPending: readonly SlotRecoveryPending[];
  canResume: boolean;
  /** Sessions available for assignment (connected, with valid snapshot). */
  availableSessions: readonly {
    sessionId: DeviceSessionId;
    label: string;
    profileAccepted: boolean;
    recommendedModern: boolean;
  }[];
}

export interface CombatInputRouterOptions {
  mode: GameMode;
  adapter?: LogicalInputAdapter;
}

export function logicalFrameToInputState(frame: LogicalInputFrame): InputState {
  return {
    left: frame.left,
    right: frame.right,
    up: frame.up,
    down: frame.down,
    block: frame.block,
    punchPressed: frame.punchPressed,
    kickPressed: frame.kickPressed,
    grabPressed: frame.grabPressed,
    special1Pressed: frame.special1Pressed,
    special2Pressed: frame.special2Pressed,
    special3Pressed: frame.special3Pressed,
    special3Held: frame.special3Held,
    special4Pressed: frame.special4Pressed,
  };
}

function sessionLabel(record: DeviceSessionRecord, index: number): string {
  const idx = record.browserIndex ?? '?';
  const short = record.sessionId.slice(0, 8);
  return `Gamepad ${index + 1} · idx ${idx} · ${short}`;
}

export class CombatInputRouter {
  private mode: GameMode;
  private readonly adapter: LogicalInputAdapter;
  private p1: SlotAssignment = { source: 'keyboard', sessionId: null, profile: null };
  private p2: SlotAssignment = { source: 'keyboard', sessionId: null, profile: null };
  private pending: PendingGamepadAssignment | null = null;
  private readonly slotRecovery = new Map<PlayerSlot, SlotRecoveryPending>();
  private pauseRequested = false;
  private combatActive = false;
  private readonly overriddenProfiles = new Map<DeviceSessionId, ControllerProfile>();
  private readonly sessionLogicalOptions = new Map<DeviceSessionId, LogicalInputOptions>();
  private runtimeUnsubscribe: (() => void) | null = null;
  private readonly processedPublicationKeys = new Set<string>();
  private inputSuspended = false;
  private assignmentAllowed = false;

  constructor(options: CombatInputRouterOptions) {
    this.mode = options.mode;
    this.adapter = options.adapter ?? new LogicalInputAdapter();
  }

  setMode(mode: GameMode): void {
    this.mode = mode;
    if (mode === 'arcade' && this.p2.source === 'gamepad') {
      this.assignKeyboard(2);
    }
  }

  attachToRuntime(runtime: InputRuntime | null): void {
    this.detachFromRuntime();
    if (!runtime) return;
    this.runtimeUnsubscribe = runtime.subscribe((pub) => this.ingestRuntimePublication(pub));
  }

  detachFromRuntime(): void {
    this.runtimeUnsubscribe?.();
    this.runtimeUnsubscribe = null;
  }

  getPublicView(registry: DeviceRegistryView | null): CombatInputRouterPublicView {
    const available: {
      sessionId: DeviceSessionId;
      label: string;
      profileAccepted: boolean;
      recommendedModern: boolean;
    }[] = [];
    if (registry) {
      let i = 0;
      for (const rec of registry.sessions) {
        if (rec.connectionState !== 'connected' || !rec.latestSnapshot) continue;
        const snap = rec.latestSnapshot;
        const recommended = recommendModernProfile(snap);
        const validation = validateProfileForSnapshot(MODERN_PROFILE, snap);
        available.push({
          sessionId: rec.sessionId,
          label: sessionLabel(rec, i),
          profileAccepted: validation.valid,
          recommendedModern: recommended !== null,
        });
        i += 1;
      }
    }
    return {
      p1: { ...this.p1 },
      p2: { ...this.p2 },
      recoveryPending: [...this.slotRecovery.values()],
      canResume: this.canResume(),
      availableSessions: available,
    };
  }

  getRecoveryStatus(): SlotRecoveryPending[] {
    return [...this.slotRecovery.values()];
  }

  canResume(): boolean {
    if (this.slotRecovery.has(1)) return false;
    if (this.mode !== 'arcade' && this.slotRecovery.has(2)) return false;
    return true;
  }

  requestResume(): boolean {
    if (!this.canResume()) return false;
    for (const assignment of [this.p1, this.p2]) {
      if (assignment.sessionId) {
        this.adapter.resetSession(assignment.sessionId, 'resume');
      }
    }
    this.pauseRequested = false;
    return true;
  }

  setInputSuspended(suspended: boolean): void {
    this.inputSuspended = suspended;
    if (suspended) {
      this.clearLogicalCombatState('config_suspend');
    }
  }

  isInputSuspended(): boolean {
    return this.inputSuspended;
  }

  /** Allow gamepad profile assignment while combat is active (pause menu). */
  setAssignmentAllowed(allowed: boolean): void {
    this.assignmentAllowed = allowed;
  }

  setProfileOverride(sessionId: DeviceSessionId, profile: ControllerProfile): void {
    this.overriddenProfiles.set(sessionId, profile);
  }

  clearProfileOverride(sessionId: DeviceSessionId): void {
    this.overriddenProfiles.delete(sessionId);
  }

  assignKeyboard(slot: PlayerSlot): boolean {
    if (slot === 2 && this.mode === 'arcade') return false;
    const prev = slot === 1 ? this.p1 : this.p2;
    if (prev.sessionId) {
      this.adapter.resetSession(prev.sessionId, 'assign_keyboard');
      this.sessionLogicalOptions.delete(prev.sessionId);
    }
    const next: SlotAssignment = { source: 'keyboard', sessionId: null, profile: null };
    if (slot === 1) this.p1 = next;
    else this.p2 = next;
    this.slotRecovery.delete(slot);
    this.pending = null;
    return true;
  }

  queueGamepadAssignment(slot: PlayerSlot, sessionId: DeviceSessionId, registry: DeviceRegistryView): boolean {
    const profile = this.resolveProfileForSession(sessionId, registry);
    if (!profile) return false;
    return this.queueGamepadWithProfile(slot, sessionId, profile, registry);
  }

  queueGamepadWithProfile(
    slot: PlayerSlot,
    sessionId: DeviceSessionId,
    profile: ControllerProfile,
    registry: DeviceRegistryView,
    logicalOptions: LogicalInputOptions = DEFAULT_LOGICAL_INPUT_OPTIONS
  ): boolean {
    if (this.combatActive && !this.assignmentAllowed) {
      const current = slot === 1 ? this.p1 : this.p2;
      if (current.source === 'gamepad') return false;
    }
    if (slot === 2 && this.mode === 'arcade') return false;
    const otherSlot: PlayerSlot = slot === 1 ? 2 : 1;
    const other = otherSlot === 1 ? this.p1 : this.p2;
    if (other.source === 'gamepad' && other.sessionId === sessionId) return false;

    const rec = registry.sessions.find((s) => s.sessionId === sessionId);
    if (!rec || rec.connectionState !== 'connected' || !rec.latestSnapshot) return false;

    const validation = validateProfileForSnapshot(profile, rec.latestSnapshot);
    if (!validation.valid) return false;

    this.pending = { slot, sessionId, profile, logicalOptions };
    return true;
  }

  applyProfileToSlotAfterConfig(
    slot: PlayerSlot,
    sessionId: DeviceSessionId,
    profile: ControllerProfile,
    logicalOptions: LogicalInputOptions = DEFAULT_LOGICAL_INPUT_OPTIONS
  ): void {
    const prev = slot === 1 ? this.p1 : this.p2;
    if (prev.sessionId && prev.sessionId !== sessionId) {
      this.adapter.resetSession(prev.sessionId, 'reassign');
    }
    this.sessionLogicalOptions.set(sessionId, logicalOptions);
    this.adapter.configureSession(sessionId, profile, logicalOptions);
    const assignment: SlotAssignment = { source: 'gamepad', sessionId, profile };
    if (slot === 1) this.p1 = assignment;
    else this.p2 = assignment;
    this.overriddenProfiles.set(sessionId, profile);
    this.slotRecovery.delete(slot);
    this.pending = null;
    this.clearLogicalCombatState('profile_config');
  }

  confirmPendingAssignment(registry: DeviceRegistryView): boolean {
    if (!this.pending) return false;
    const { slot, sessionId, profile, logicalOptions } = this.pending;
    const rec = registry.sessions.find((s) => s.sessionId === sessionId);
    if (!rec || rec.connectionState !== 'connected' || !rec.latestSnapshot) {
      this.pending = null;
      return false;
    }
    const validation = validateProfileForSnapshot(profile, rec.latestSnapshot);
    if (!validation.valid) {
      this.pending = null;
      return false;
    }

    const prev = slot === 1 ? this.p1 : this.p2;
    if (prev.sessionId && prev.sessionId !== sessionId) {
      this.adapter.resetSession(prev.sessionId, 'reassign');
    }
    this.sessionLogicalOptions.set(sessionId, logicalOptions);
    this.adapter.configureSession(sessionId, profile, logicalOptions);
    const assignment: SlotAssignment = { source: 'gamepad', sessionId, profile };
    if (slot === 1) this.p1 = assignment;
    else this.p2 = assignment;
    this.pending = null;
    this.slotRecovery.delete(slot);
    return true;
  }

  cancelPendingAssignment(): void {
    this.pending = null;
  }

  getPendingAssignment(): PendingGamepadAssignment | null {
    return this.pending ? { ...this.pending } : null;
  }

  getSlotAssignment(slot: PlayerSlot): SlotAssignment {
    return slot === 1 ? { ...this.p1 } : { ...this.p2 };
  }

  usesGamepad(slot: PlayerSlot): boolean {
    return (slot === 1 ? this.p1 : this.p2).source === 'gamepad';
  }

  p1TouchCombatEnabled(): boolean {
    return !this.usesGamepad(1);
  }

  onMatchBegin(): void {
    this.combatActive = true;
    this.adapter.resetAll('match_begin');
    this.pauseRequested = false;
    this.slotRecovery.clear();
    this.processedPublicationKeys.clear();
  }

  onMatchEnd(): void {
    this.combatActive = false;
    this.clearLogicalCombatState('match_end');
  }

  onPause(): void {
    this.clearLogicalCombatState('pause');
  }

  clearKeyboardQueues(queues: KeyboardQueues): void {
    queues.p1 = {};
    queues.p2 = {};
  }

  dispose(): void {
    this.detachFromRuntime();
    this.combatActive = false;
    this.clearLogicalCombatState('dispose');
    this.p1 = { source: 'keyboard', sessionId: null, profile: null };
    this.p2 = { source: 'keyboard', sessionId: null, profile: null };
    this.pending = null;
    this.slotRecovery.clear();
  }

  private clearLogicalCombatState(reason: string): void {
    this.adapter.resetAll(reason);
    this.pauseRequested = false;
    this.processedPublicationKeys.clear();
  }

  consumePauseRequest(): boolean {
    const v = this.pauseRequested;
    this.pauseRequested = false;
    return v;
  }

  ingestRuntimePublication(publication: InputRuntimePublication): void {
    if (publication.kind === 'apiStatus') {
      if (publication.apiStatus !== 'available') {
        this.handleApiUnavailable();
      }
      return;
    }

    if (publication.kind === 'snapshotCleared') {
      this.handleSnapshotCleared(publication.sessionId);
      return;
    }

    if (publication.kind === 'sessionDisconnected') {
      this.handleSessionDisconnected(publication.sessionId);
      return;
    }

    if (publication.kind === 'snapshot') {
      const key = `${publication.sessionId}:${publication.snapshot.snapshotGeneration}`;
      if (this.processedPublicationKeys.has(key)) return;
      this.processedPublicationKeys.add(key);
      if (this.processedPublicationKeys.size > 256) {
        this.processedPublicationKeys.clear();
      }
      this.processSnapshotPublication(
        publication.sessionId,
        publication.snapshot,
        publication.timestampMs
      );
    }
  }

  /** @deprecated Prefer runtime subscription; kept for listing UI metadata only. */
  refreshRegistryMetadata(registry: DeviceRegistryView | null): void {
    void registry;
  }

  private slotForSession(sessionId: DeviceSessionId): PlayerSlot | null {
    if (this.p1.source === 'gamepad' && this.p1.sessionId === sessionId) return 1;
    if (this.p2.source === 'gamepad' && this.p2.sessionId === sessionId) return 2;
    return null;
  }

  private humanSlotRequiresRecovery(slot: PlayerSlot): boolean {
    if (slot === 2 && this.mode === 'arcade') return false;
    const assignment = slot === 1 ? this.p1 : this.p2;
    return assignment.source === 'gamepad';
  }

  private handleSessionDisconnected(sessionId: DeviceSessionId): void {
    const slot = this.slotForSession(sessionId);
    if (slot === null || !this.combatActive) return;
    this.markSlotRecovery(slot, sessionId);
    this.pauseRequested = true;
    this.adapter.resetSession(sessionId, 'disconnect');
  }

  private handleSnapshotCleared(sessionId: DeviceSessionId): void {
    const slot = this.slotForSession(sessionId);
    if (slot === null) return;
    this.adapter.resetSession(sessionId, 'snapshot_cleared');
    if (this.combatActive && this.humanSlotRequiresRecovery(slot)) {
      this.markSlotRecovery(slot, sessionId);
      this.pauseRequested = true;
    }
  }

  private handleApiUnavailable(): void {
    for (const slot of [1, 2] as const) {
      const assignment = slot === 1 ? this.p1 : this.p2;
      if (assignment.source === 'gamepad' && assignment.sessionId) {
        this.adapter.resetSession(assignment.sessionId, 'api_unavailable');
        if (this.combatActive && this.humanSlotRequiresRecovery(slot)) {
          this.markSlotRecovery(slot, assignment.sessionId);
          this.pauseRequested = true;
        }
      }
    }
  }

  private markSlotRecovery(slot: PlayerSlot, sessionId: DeviceSessionId): void {
    this.slotRecovery.set(slot, {
      slot,
      sessionId,
      message: `Jogador ${slot} perdeu o controle (gamepad indisponível).`,
    });
  }

  private processSnapshotPublication(
    sessionId: DeviceSessionId,
    snapshot: import('./types').DeviceSnapshot,
    timestampMs: number
  ): void {
    if (this.inputSuspended) return;
    const slot = this.slotForSession(sessionId);
    if (slot === null) return;
    const assignment = slot === 1 ? this.p1 : this.p2;
    const logical = this.adapter.getOrCreateSession(sessionId);
    const storedOptions = this.sessionLogicalOptions.get(sessionId) ?? DEFAULT_LOGICAL_INPUT_OPTIONS;
    if (!logical.getProfile() && assignment.profile) {
      this.adapter.configureSession(sessionId, assignment.profile, storedOptions);
    }
    const processed = logical.process(snapshot, timestampMs);
    if (!processed.sessionMatched || !processed.profileAccepted) return;
    if (processed.frame.pausePressed) {
      this.pauseRequested = true;
    }
  }

  resolveProfileForSession(
    sessionId: DeviceSessionId,
    registry: DeviceRegistryView
  ): ControllerProfile | null {
    const rec = registry.sessions.find((s) => s.sessionId === sessionId);
    if (!rec) return null;
    return this.resolveProfile(rec);
  }

  private resolveProfile(rec: DeviceSessionRecord): ControllerProfile | null {
    const override = this.overriddenProfiles.get(rec.sessionId);
    if (override) return override;
    const snap = rec.latestSnapshot;
    if (!snap) return null;
    const modern = recommendModernProfile(snap);
    if (modern) return modern;
    return null;
  }

  buildPlayerInput(
    slot: PlayerSlot,
    heldCodes: ReadonlySet<string>,
    queues: KeyboardQueues,
    touch: TouchHeldState | null
  ): InputState {
    const assignment = slot === 1 ? this.p1 : this.p2;

    if (assignment.source === 'gamepad' && assignment.sessionId) {
      const logical = this.adapter.getOrCreateSession(assignment.sessionId);
      return logicalFrameToInputState(logical.consumeEdges());
    }

    const queue = slot === 1 ? { ...queues.p1 } : { ...queues.p2 };
    if (slot === 1) {
      queues.p1 = {};
      return buildKeyboardP1Input(this.mode, heldCodes, queue, touch, this.p1TouchCombatEnabled());
    }
    if (this.mode === 'arcade') {
      return createEmptyInput();
    }
    queues.p2 = {};
    return buildKeyboardP2Input(heldCodes, queue);
  }
}