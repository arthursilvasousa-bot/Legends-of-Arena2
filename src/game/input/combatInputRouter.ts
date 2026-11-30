/**
 * GAME-FEAT-01E — routes physical/logical input to per-player InputState for combat.
 */

import { createEmptyInput } from '../combatEngine';
import type { GameMode, InputState } from '../types';
import type { ControllerProfile, LogicalInputOptions } from './profiles/types';
import {
  DEFAULT_COMBO_OPTIONS,
  DEFAULT_LOGICAL_INPUT_OPTIONS,
  normalizationOptionsForProfile,
} from './profiles/types';
import {
  recommendCompatibleFallbackProfile,
  recommendModernProfile,
  validateProfileForSnapshot,
} from './profiles/validation';
import { formatGamepadDisplayName } from './gamepadSource';
import { resolveSavedProfileForDevice } from './inputPersistence';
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
import type { MobileInputBridge } from './mobile/mobileInputBridge';

export type PlayerSlot = 1 | 2;
export type CombatInputSource = 'keyboard' | 'gamepad' | 'mobile';

export interface SlotAssignment {
  source: CombatInputSource;
  sessionId: DeviceSessionId | null;
  mobileSessionId: string | null;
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

export interface ResumeBlockedReason {
  slot?: PlayerSlot;
  code:
    | 'slot_recovery'
    | 'mobile_rearm'
    | 'mobile_suspended'
    | 'mobile_host_live'
    | 'none';
  detail?: string;
}

export interface CombatInputRouterPublicView {
  p1: SlotAssignment;
  p2: SlotAssignment;
  recoveryPending: readonly SlotRecoveryPending[];
  canResume: boolean;
  resumeBlocked: ResumeBlockedReason;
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
  const idx = record.browserIndex ?? index;
  const name = formatGamepadDisplayName(record.browserId, idx);
  return `${name} · porta ${idx + 1}`;
}

export class CombatInputRouter {
  private mode: GameMode;
  private readonly adapter: LogicalInputAdapter;
  private p1: SlotAssignment = { source: 'keyboard', sessionId: null, mobileSessionId: null, profile: null };
  private p2: SlotAssignment = { source: 'keyboard', sessionId: null, mobileSessionId: null, profile: null };
  private mobileBridge: MobileInputBridge | null = null;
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
  private lastResumeAttempt: { at: number; ok: boolean; blocked: ResumeBlockedReason } | null = null;

  constructor(options: CombatInputRouterOptions) {
    this.mode = options.mode;
    this.adapter = options.adapter ?? new LogicalInputAdapter();
  }

  attachMobileBridge(bridge: MobileInputBridge | null): void {
    this.mobileBridge = bridge;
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
        const resolved = this.resolveProfile(rec);
        available.push({
          sessionId: rec.sessionId,
          label: sessionLabel(rec, i),
          profileAccepted: resolved !== null,
          recommendedModern: recommended !== null,
        });
        i += 1;
      }
    }
    const blocked = this.getResumeBlockedReason();
    return {
      p1: { ...this.p1 },
      p2: { ...this.p2 },
      recoveryPending: [...this.slotRecovery.values()],
      canResume: blocked.code === 'none',
      resumeBlocked: blocked,
      availableSessions: available,
    };
  }

  isCombatActive(): boolean {
    return this.combatActive;
  }

  getResumeBlockedReason(): ResumeBlockedReason {
    if (this.slotRecovery.has(1)) {
      return { slot: 1, code: 'slot_recovery', detail: this.slotRecovery.get(1)?.message };
    }
    if (this.mode !== 'arcade' && this.slotRecovery.has(2)) {
      return { slot: 2, code: 'slot_recovery', detail: this.slotRecovery.get(2)?.message };
    }
    for (const slot of [1, 2] as const) {
      if (this.mode === 'arcade' && slot === 2) continue;
      const assignment = slot === 1 ? this.p1 : this.p2;
      if (assignment.source !== 'mobile' || !assignment.mobileSessionId || !this.mobileBridge) continue;
      const inspect = this.mobileBridge.inspectSlot(slot);
      if (!inspect) continue;
      if (this.assignmentAllowed) {
        if (!inspect.hostLive) {
          return { slot, code: 'mobile_host_live', detail: 'hostLive=false' };
        }
        if (inspect.requiresRearm) {
          return { slot, code: 'mobile_rearm', detail: 'requires neutral frame on phone' };
        }
        if (inspect.suspended) {
          return { slot, code: 'mobile_suspended', detail: 'mobile input suspended' };
        }
        continue;
      }
      // MOB-BUG-015: watchdog suspend does not block canResume until pause opens.
      // MOB-BUG-017: rearm after recovery (not watchdog-suspended) blocks resume until neutral frame.
      if (this.combatActive && inspect.requiresRearm && !inspect.suspended) {
        return { slot, code: 'mobile_rearm', detail: 'requires neutral frame on phone' };
      }
    }
    return { code: 'none' };
  }

  getLastResumeAttempt(): typeof this.lastResumeAttempt {
    return this.lastResumeAttempt;
  }

  getRecoveryStatus(): SlotRecoveryPending[] {
    return [...this.slotRecovery.values()];
  }

  canResume(): boolean {
    return this.getResumeBlockedReason().code === 'none';
  }

  requestResume(): boolean {
    const blocked = this.getResumeBlockedReason();
    if (blocked.code !== 'none') {
      this.lastResumeAttempt = { at: Date.now(), ok: false, blocked };
      return false;
    }
    for (const assignment of [this.p1, this.p2]) {
      if (assignment.sessionId) {
        this.adapter.resetSession(assignment.sessionId, 'resume');
      }
    }
    this.pauseRequested = false;
    this.lastResumeAttempt = { at: Date.now(), ok: true, blocked: { code: 'none' } };
    return true;
  }

  noteMobileTransportResumed(slot: PlayerSlot, mobileSessionId: string): void {
    const assignment = slot === 1 ? this.p1 : this.p2;
    if (assignment.source !== 'mobile' || assignment.mobileSessionId !== mobileSessionId) return;
    this.slotRecovery.delete(slot);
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
    if (prev.source === 'mobile') {
      this.mobileBridge?.clearSlot(slot, 'revoked');
    }
    const next: SlotAssignment = { source: 'keyboard', sessionId: null, mobileSessionId: null, profile: null };
    if (slot === 1) this.p1 = next;
    else this.p2 = next;
    this.slotRecovery.delete(slot);
    this.pending = null;
    return true;
  }

  queueGamepadAssignment(slot: PlayerSlot, sessionId: DeviceSessionId, registry: DeviceRegistryView): boolean {
    const rec = registry.sessions.find((s) => s.sessionId === sessionId);
    if (!rec) return false;
    const entry = this.resolveProfileEntry(rec);
    if (!entry) return false;
    return this.queueGamepadWithProfile(slot, sessionId, entry.profile, registry, entry.logicalOptions);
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
    const assignment: SlotAssignment = { source: 'gamepad', sessionId, mobileSessionId: null, profile };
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
    const assignment: SlotAssignment = { source: 'gamepad', sessionId, mobileSessionId: null, profile };
    if (slot === 1) this.p1 = assignment;
    else this.p2 = assignment;
    this.pending = null;
    this.slotRecovery.delete(slot);
    return true;
  }

  applyMobileAssignment(slot: PlayerSlot, mobileSessionId: string, assignmentGeneration: number): boolean {
    if (this.combatActive && !this.assignmentAllowed) {
      const current = slot === 1 ? this.p1 : this.p2;
      if (current.source === 'mobile' && current.mobileSessionId !== mobileSessionId) return false;
    }
    if (slot === 2 && this.mode === 'arcade') return false;
    const otherSlot: PlayerSlot = slot === 1 ? 2 : 1;
    const other = otherSlot === 1 ? this.p1 : this.p2;
    if (other.mobileSessionId === mobileSessionId) return false;
    const prev = slot === 1 ? this.p1 : this.p2;
    if (prev.source === 'mobile' && prev.mobileSessionId && prev.mobileSessionId !== mobileSessionId) {
      this.mobileBridge?.clearSlot(slot, 'revoked');
    }
    if (prev.sessionId) {
      this.adapter.resetSession(prev.sessionId, 'reassign');
      this.sessionLogicalOptions.delete(prev.sessionId);
    }
    const assignment: SlotAssignment = {
      source: 'mobile',
      sessionId: null,
      mobileSessionId,
      profile: null,
    };
    if (slot === 1) this.p1 = assignment;
    else this.p2 = assignment;
    this.mobileBridge?.registerAssignment(slot, mobileSessionId, assignmentGeneration);
    if (prev.mobileSessionId === mobileSessionId) {
      this.slotRecovery.delete(slot);
    }
    this.pending = null;
    return true;
  }

  releaseMobileSlot(slot: PlayerSlot): void {
    const prev = slot === 1 ? this.p1 : this.p2;
    if (prev.source !== 'mobile') return;
    const next: SlotAssignment = { source: 'keyboard', sessionId: null, mobileSessionId: null, profile: null };
    if (slot === 1) this.p1 = next;
    else this.p2 = next;
    this.mobileBridge?.clearSlot(slot, 'revoked');
    this.slotRecovery.delete(slot);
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

  usesMobile(slot: PlayerSlot): boolean {
    return (slot === 1 ? this.p1 : this.p2).source === 'mobile';
  }

  p1TouchCombatEnabled(): boolean {
    return !this.usesGamepad(1) && !this.usesMobile(1);
  }

  onMatchBegin(): void {
    this.combatActive = true;
    this.adapter.resetAll('match_begin');
    this.mobileBridge?.onMatchBegin();
    this.pauseRequested = false;
    this.slotRecovery.clear();
    this.processedPublicationKeys.clear();
  }

  onMatchEnd(): void {
    this.combatActive = false;
    this.mobileBridge?.onMatchEnd();
    this.clearLogicalCombatState('match_end');
  }

  onPause(): void {
    this.mobileBridge?.onPause();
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
    this.p1 = { source: 'keyboard', sessionId: null, mobileSessionId: null, profile: null };
    this.p2 = { source: 'keyboard', sessionId: null, mobileSessionId: null, profile: null };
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

  isPauseRequested(): boolean {
    return this.pauseRequested;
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

  handleMobileBridgeEvent(event: { slot: PlayerSlot; reason: string }): void {
    const assignment = event.slot === 1 ? this.p1 : this.p2;
    if (assignment.source !== 'mobile' || !assignment.mobileSessionId) return;
    if (event.reason === 'host_lost' || event.reason === 'revoked') {
      if (this.combatActive) {
        this.markSlotRecovery(event.slot, assignment.mobileSessionId, 'mobile');
        this.pauseRequested = true;
      }
      return;
    }
    if (event.reason === 'transport_lost') {
      this.markSlotRecovery(event.slot, assignment.mobileSessionId, 'mobile');
      if (this.combatActive) this.pauseRequested = true;
    }
  }

  private humanSlotRequiresRecovery(slot: PlayerSlot): boolean {
    if (slot === 2 && this.mode === 'arcade') return false;
    const assignment = slot === 1 ? this.p1 : this.p2;
    return assignment.source === 'gamepad' || assignment.source === 'mobile';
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

  private markSlotRecovery(slot: PlayerSlot, sessionId: DeviceSessionId, kind: 'gamepad' | 'mobile' = 'gamepad'): void {
    this.slotRecovery.set(slot, {
      slot,
      sessionId,
      message:
        kind === 'mobile'
          ? `Jogador ${slot} — controle mobile indisponível (reconecte o celular e toque Continuar após rearmar).`
          : `Jogador ${slot} perdeu o controle (gamepad indisponível).`,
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

  private resolveProfileEntry(
    rec: DeviceSessionRecord
  ): { profile: ControllerProfile; logicalOptions: LogicalInputOptions } | null {
    const snap = rec.latestSnapshot;
    if (!snap) return null;
    const override = this.overriddenProfiles.get(rec.sessionId);
    if (override) {
      return {
        profile: override,
        logicalOptions: this.sessionLogicalOptions.get(rec.sessionId) ?? {
          normalization: normalizationOptionsForProfile(override),
          combo: DEFAULT_COMBO_OPTIONS,
        },
      };
    }
    const saved = resolveSavedProfileForDevice(rec.browserId);
    if (saved && validateProfileForSnapshot(saved.profile, snap).valid) {
      return saved;
    }
    const modern = recommendModernProfile(snap);
    if (modern) {
      return { profile: modern, logicalOptions: DEFAULT_LOGICAL_INPUT_OPTIONS };
    }
    const fallback = recommendCompatibleFallbackProfile(snap);
    if (fallback) {
      return {
        profile: fallback,
        logicalOptions: {
          normalization: normalizationOptionsForProfile(fallback),
          combo: DEFAULT_COMBO_OPTIONS,
        },
      };
    }
    return null;
  }

  private resolveProfile(rec: DeviceSessionRecord): ControllerProfile | null {
    return this.resolveProfileEntry(rec)?.profile ?? null;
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

    if (assignment.source === 'mobile' && assignment.mobileSessionId && this.mobileBridge) {
      if (this.mobileBridge.consumePauseRequest()) {
        this.pauseRequested = true;
      }
      return this.mobileBridge.consumePlayerInput(slot);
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