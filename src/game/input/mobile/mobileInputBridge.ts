import { createEmptyInput } from '../../combatEngine';
import type { InputState } from '../../types';
import type { PlayerSlot } from '../combatInputRouter';
import {
  EMPTY_MOBILE_EDGES,
  EMPTY_MOBILE_HELD,
  type InputRelayPayload,
  type MobileEdgesWire,
  type MobileHeldWire,
} from './types';
import { mobileCombatDiagnostics } from './mobileCombatDiagnostics';

const WATCHDOG_MS = 500;

interface SlotBridgeState {
  remoteSessionId: string;
  assignmentGeneration: number;
  lastSeq: number;
  held: MobileHeldWire;
  pendingEdges: Partial<MobileEdgesWire>;
  lastValidFrameAt: number;
  /** Last host-side relay delivery (including while ingest is blocked), for transport liveness. */
  lastRelayReceivedAt: number;
  suspended: boolean;
  requiresRearm: boolean;
  hostLive: boolean;
}

export interface MobileBridgeWatchdogEvent {
  slot: PlayerSlot;
  reason: 'watchdog' | 'suspended' | 'revoked' | 'host_lost' | 'stale_generation' | 'transport_lost';
}

export type MobileBridgeListener = (event: MobileBridgeWatchdogEvent) => void;

function mergeEdges(target: Partial<MobileEdgesWire>, edges: MobileEdgesWire): void {
  for (const key of Object.keys(edges) as (keyof MobileEdgesWire)[]) {
    if (edges[key]) target[key] = true;
  }
}

export class MobileInputBridge {
  private readonly clock: () => number;
  private readonly slots: { 1: SlotBridgeState | null; 2: SlotBridgeState | null } = { 1: null, 2: null };
  private readonly bySession = new Map<string, PlayerSlot>();
  private readonly listeners = new Set<MobileBridgeListener>();
  private pauseEdgePending = false;

  constructor(options?: { clock?: () => number }) {
    this.clock = options?.clock ?? (() => Date.now());
  }

  subscribe(listener: MobileBridgeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: MobileBridgeWatchdogEvent): void {
    for (const l of this.listeners) l(event);
  }

  getWatchdogMs(): number {
    return WATCHDOG_MS;
  }

  isSlotMobile(slot: PlayerSlot): boolean {
    return this.slots[slot] !== null && this.slots[slot]!.hostLive;
  }

  getSessionForSlot(slot: PlayerSlot): string | null {
    return this.slots[slot]?.remoteSessionId ?? null;
  }

  getSlotForRemoteSession(remoteSessionId: string): PlayerSlot | null {
    return this.bySession.get(remoteSessionId) ?? null;
  }

  touchTransportLiveness(slot: PlayerSlot, now = this.clock()): void {
    const s = this.slots[slot];
    if (s?.hostLive) s.lastRelayReceivedAt = now;
  }

  registerAssignment(slot: PlayerSlot, remoteSessionId: string, assignmentGeneration: number): void {
    const prev = this.slots[slot];
    if (
      prev &&
      prev.remoteSessionId === remoteSessionId &&
      prev.assignmentGeneration === assignmentGeneration &&
      prev.hostLive
    ) {
      return;
    }
    if (prev && prev.remoteSessionId !== remoteSessionId) {
      this.bySession.delete(prev.remoteSessionId);
    }
    const next: SlotBridgeState = {
      remoteSessionId,
      assignmentGeneration,
      lastSeq: -1,
      held: { ...EMPTY_MOBILE_HELD },
      pendingEdges: {},
      lastValidFrameAt: this.clock(),
      lastRelayReceivedAt: this.clock(),
      suspended: false,
      requiresRearm: true,
      hostLive: true,
    };
    this.slots[slot] = next;
    this.bySession.set(remoteSessionId, slot);
  }

  clearSlot(slot: PlayerSlot, reason: MobileBridgeWatchdogEvent['reason'] = 'revoked'): void {
    const s = this.slots[slot];
    if (!s) return;
    this.bySession.delete(s.remoteSessionId);
    this.slots[slot] = null;
    this.emit({ slot, reason });
  }

  clearAll(reason: MobileBridgeWatchdogEvent['reason'] = 'host_lost'): void {
    for (const slot of [1, 2] as const) {
      if (this.slots[slot]) this.clearSlot(slot, reason);
    }
    this.pauseEdgePending = false;
  }

  markHostDisconnected(): void {
    for (const slot of [1, 2] as const) {
      const s = this.slots[slot];
      if (s) {
        s.hostLive = false;
        s.held = { ...EMPTY_MOBILE_HELD };
        s.pendingEdges = {};
        this.emit({ slot, reason: 'host_lost' });
      }
    }
  }

  markTransportLost(slot: PlayerSlot): void {
    const s = this.slots[slot];
    if (!s || !s.hostLive) return;
    s.suspended = true;
    s.requiresRearm = true;
    s.held = { ...EMPTY_MOBILE_HELD };
    s.pendingEdges = {};
    this.emit({ slot, reason: 'transport_lost' });
  }

  markSuspended(slot: PlayerSlot, assignmentGeneration: number): void {
    const s = this.slots[slot];
    if (!s || s.assignmentGeneration !== assignmentGeneration) return;
    s.suspended = true;
    s.requiresRearm = true;
    s.held = { ...EMPTY_MOBILE_HELD };
    s.pendingEdges = {};
    this.emit({ slot, reason: 'suspended' });
  }

  ingestRelay(payload: InputRelayPayload, now = this.clock()): boolean {
    const slot = payload.slot;
    const state = this.slots[slot];
    if (!state || state.remoteSessionId !== payload.remoteSessionId) {
      mobileCombatDiagnostics.noteRelayDrop('no_slot');
      return false;
    }
    if (!state.hostLive) {
      mobileCombatDiagnostics.noteRelayDrop('host_live');
      return false;
    }
    if (payload.assignmentGeneration !== state.assignmentGeneration) {
      if (payload.assignmentGeneration < state.assignmentGeneration) {
        this.emit({ slot, reason: 'stale_generation' });
      }
      mobileCombatDiagnostics.noteRelayDrop('stale_gen');
      return false;
    }
    if (payload.seq < state.lastSeq) {
      mobileCombatDiagnostics.noteRelayDrop('seq');
      return false;
    }
    if (payload.seq === state.lastSeq) return true;
    state.lastSeq = payload.seq;
    state.lastValidFrameAt = now;
    state.lastRelayReceivedAt = now;
    if (state.requiresRearm) {
      const neutralHeld = !Object.values(payload.held).some(Boolean);
      const neutralEdges = !Object.values(payload.edges).some(Boolean);
      if (!neutralHeld || !neutralEdges) {
        mobileCombatDiagnostics.noteRelayDrop('rearm');
        return false;
      }
      state.requiresRearm = false;
      state.suspended = false;
      state.held = { ...EMPTY_MOBILE_HELD };
      mobileCombatDiagnostics.noteRelayAccepted();
      return true;
    }
    if (state.suspended) {
      mobileCombatDiagnostics.noteRelayDrop('suspended');
      return false;
    }
    state.held = { ...payload.held };
    mergeEdges(state.pendingEdges, payload.edges);
    if (payload.edges.pausePressed || payload.edges.startPressed || payload.edges.openMenuPressed) {
      this.pauseEdgePending = true;
    }
    mobileCombatDiagnostics.noteRelayAccepted();
    return true;
  }

  consumePauseRequest(): boolean {
    const v = this.pauseEdgePending;
    this.pauseEdgePending = false;
    return v;
  }

  notePauseEdgeFromNavigation(): void {
    this.pauseEdgePending = true;
  }

  drainNavigationInput(
    slot: PlayerSlot,
    options: { menuMode: boolean; allowDirectionNav: boolean }
  ): {
    up: boolean;
    down: boolean;
    left: boolean;
    right: boolean;
    confirm: boolean;
    back: boolean;
    select: boolean;
    start: boolean;
    openMenu: boolean;
    pauseRequest: boolean;
  } | null {
    const state = this.slots[slot];
    if (!state || !state.hostLive || state.suspended || state.requiresRearm) {
      return null;
    }

    const edges = state.pendingEdges;
    const held = state.held;

    const confirm = !!(
      edges.confirmPressed ||
      edges.selectPressed ||
      (options.menuMode && edges.punchPressed)
    );
    const back = !!(edges.backPressed || (options.menuMode && edges.kickPressed));
    const select = !!edges.selectPressed;
    const start = !!(edges.startPressed || edges.pausePressed);
    const openMenu = !!edges.openMenuPressed;

    let pauseRequest = false;
    if (!options.menuMode) {
      pauseRequest = !!(edges.startPressed || edges.pausePressed || edges.openMenuPressed);
    }

    if (options.menuMode) {
      const menuClear: (keyof MobileEdgesWire)[] = [
        'confirmPressed',
        'backPressed',
        'selectPressed',
        'startPressed',
        'pausePressed',
        'openMenuPressed',
      ];
      for (const k of menuClear) {
        if (edges[k]) edges[k] = false;
      }
      if (confirm) edges.punchPressed = false;
      if (back) edges.kickPressed = false;
    } else {
      const pauseClear: (keyof MobileEdgesWire)[] = ['startPressed', 'pausePressed', 'openMenuPressed'];
      for (const k of pauseClear) {
        if (edges[k]) edges[k] = false;
      }
    }

    return {
      up: options.allowDirectionNav ? held.up : false,
      down: options.allowDirectionNav ? held.down : false,
      left: options.allowDirectionNav ? held.left : false,
      right: options.allowDirectionNav ? held.right : false,
      confirm: options.menuMode ? confirm : false,
      back: options.menuMode ? back : false,
      select: options.menuMode ? select : false,
      start: options.menuMode ? start : false,
      openMenu: options.menuMode ? openMenu : false,
      pauseRequest,
    };
  }

  consumePlayerInput(slot: PlayerSlot): InputState {
    const state = this.slots[slot];
    if (!state || !state.hostLive || state.suspended || state.requiresRearm) {
      mobileCombatDiagnostics.noteConsume(true);
      return createEmptyInput();
    }
    const edges = state.pendingEdges;
    state.pendingEdges = {};
    mobileCombatDiagnostics.noteConsume(false);
    mobileCombatDiagnostics.noteDeliveredInput(slot, {
      right: state.held.right,
      left: state.held.left,
      punchPressed: !!edges.punchPressed,
      block: state.held.block,
    });
    return {
      ...createEmptyInput(),
      left: state.held.left,
      right: state.held.right,
      up: state.held.up,
      down: state.held.down,
      block: state.held.block,
      special3Held: state.held.special3Held,
      punchPressed: !!edges.punchPressed,
      kickPressed: !!edges.kickPressed,
      grabPressed: !!edges.grabPressed,
      special1Pressed: !!edges.special1Pressed,
      special2Pressed: !!edges.special2Pressed,
      special3Pressed: !!edges.special3Pressed,
      special4Pressed: !!edges.special4Pressed,
    };
  }

  runWatchdog(now = this.clock()): void {
    for (const slot of [1, 2] as const) {
      const s = this.slots[slot];
      if (!s || !s.hostLive || s.requiresRearm) continue;
      if (s.suspended) continue;
      if (now - s.lastRelayReceivedAt > WATCHDOG_MS) {
        s.suspended = true;
        s.requiresRearm = true;
        s.held = { ...EMPTY_MOBILE_HELD };
        s.pendingEdges = {};
        this.emit({ slot, reason: 'watchdog' });
      }
    }
  }

  /** Clears stale edges/hold mirror at round boundary; does not force mobile rearm (pairing arms separately). */
  onMatchBegin(): void {
    for (const slot of [1, 2] as const) {
      const s = this.slots[slot];
      if (!s) continue;
      s.pendingEdges = {};
      s.held = { ...EMPTY_MOBILE_HELD };
      s.lastValidFrameAt = this.clock();
      s.lastRelayReceivedAt = this.clock();
    }
    this.pauseEdgePending = false;
  }

  onPause(): void {
    for (const slot of [1, 2] as const) {
      const s = this.slots[slot];
      if (!s) continue;
      s.pendingEdges = {};
    }
    this.pauseEdgePending = false;
  }

  onMatchEnd(): void {
    this.onPause();
  }

  inspectSlot(slot: PlayerSlot): Record<string, unknown> | null {
    const s = this.slots[slot];
    if (!s) return null;
    const pendingEdgeKeys: string[] = [];
    for (const key of Object.keys(s.pendingEdges) as (keyof typeof s.pendingEdges)[]) {
      if (s.pendingEdges[key]) pendingEdgeKeys.push(String(key));
    }
    return {
      remoteSessionIdPrefix: s.remoteSessionId.slice(0, 8),
      assignmentGeneration: s.assignmentGeneration,
      requiresRearm: s.requiresRearm,
      suspended: s.suspended,
      hostLive: s.hostLive,
      lastSeq: s.lastSeq,
      lastRelayReceivedAt: s.lastRelayReceivedAt,
      held: { ...s.held },
      pendingEdgeKeys,
    };
  }
}