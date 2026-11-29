import { EMPTY_EDGES, EMPTY_HELD, type MobileEdgeState, type MobileHeldState } from './protocol';
import { normalizeHeldOpposite } from './validation';

export interface InputRelayState {
  readonly remoteSessionId: string;
  assignedSlot: 1 | 2 | null;
  authorized: boolean;
  inputSuspended: boolean;
  assignmentGeneration: number;
  awaitingRearm: boolean;
  lastSeq: number;
  held: MobileHeldState;
  edges: MobileEdgeState;
  /** Last valid input or assignment window start (ms, server clock). */
  lastInputAt: number;
  lastHeartbeatAt: number;
  transportConnected: boolean;
  /** Wall-clock ms when recovery reservation ends; fixed at first transport loss. */
  recoveryReservedUntil: number | null;
  recoveryCredentialDigest: Buffer | null;
  recoveryAttemptCount: number;
}

export function createInputRelayState(remoteSessionId: string): InputRelayState {
  return {
    remoteSessionId,
    assignedSlot: null,
    authorized: false,
    inputSuspended: false,
    assignmentGeneration: 0,
    awaitingRearm: false,
    lastSeq: -1,
    held: { ...EMPTY_HELD },
    edges: { ...EMPTY_EDGES },
    lastInputAt: 0,
    lastHeartbeatAt: 0,
    transportConnected: false,
    recoveryReservedUntil: null,
    recoveryCredentialDigest: null,
    recoveryAttemptCount: 0,
  };
}

export function isNeutralInput(
  held: Record<string, boolean>,
  edges: Record<string, boolean>
): boolean {
  return !Object.values(held).some(Boolean) && !Object.values(edges).some(Boolean);
}

export function bumpAssignmentGeneration(state: InputRelayState, now: number): number {
  state.assignmentGeneration += 1;
  state.lastSeq = -1;
  state.awaitingRearm = true;
  state.inputSuspended = false;
  neutralizeInputState(state);
  state.lastInputAt = now;
  return state.assignmentGeneration;
}

export type InputFrameResult =
  | { ok: true; edgesFresh: MobileEdgeState; held: MobileHeldState; seq: number; assignmentGeneration: number }
  | { ok: false; code: 'SEQ_DUPLICATE' | 'SEQ_STALE' | 'GEN_MISMATCH' | 'REARM_REQUIRED' };

export function applyInputFrame(
  state: InputRelayState,
  generation: number,
  seq: number,
  heldRaw: Record<string, boolean>,
  edgesRaw: Record<string, boolean>,
  now: number,
  relayEdges: boolean
): InputFrameResult {
  if (generation !== state.assignmentGeneration) {
    return { ok: false, code: generation < state.assignmentGeneration ? 'GEN_MISMATCH' : 'GEN_MISMATCH' };
  }
  if (state.awaitingRearm) {
    if (!isNeutralInput(heldRaw, edgesRaw)) {
      return { ok: false, code: 'REARM_REQUIRED' };
    }
    state.awaitingRearm = false;
    state.inputSuspended = false;
    state.lastSeq = seq;
    state.lastInputAt = now;
    return {
      ok: true,
      edgesFresh: { ...EMPTY_EDGES },
      held: { ...EMPTY_HELD },
      seq,
      assignmentGeneration: state.assignmentGeneration,
    };
  }
  if (seq <= state.lastSeq) {
    return { ok: false, code: seq === state.lastSeq ? 'SEQ_DUPLICATE' : 'SEQ_STALE' };
  }
  const heldNorm = normalizeHeldOpposite(heldRaw) as unknown as MobileHeldState;
  state.lastSeq = seq;
  state.lastInputAt = now;
  state.held = { ...state.held, ...heldNorm };

  let edgesFresh: MobileEdgeState = { ...EMPTY_EDGES };
  if (relayEdges) {
    edgesFresh = { ...EMPTY_EDGES, ...edgesRaw } as MobileEdgeState;
    for (const key of Object.keys(edgesRaw) as (keyof MobileEdgeState)[]) {
      if (edgesRaw[key as keyof typeof edgesRaw]) {
        (state.edges as MobileEdgeState)[key] = true;
      }
    }
  }

  return {
    ok: true,
    edgesFresh,
    held: state.held,
    seq,
    assignmentGeneration: state.assignmentGeneration,
  };
}

export function neutralizeInputState(state: InputRelayState): void {
  state.held = { ...EMPTY_HELD };
  state.edges = { ...EMPTY_EDGES };
}

export function checkInputTimeout(state: InputRelayState, now: number, timeoutMs: number): boolean {
  if (!state.assignedSlot || !state.authorized) return false;
  if (!state.transportConnected) return false;
  if (state.inputSuspended) return false;
  if (now - state.lastInputAt <= timeoutMs) return false;
  state.inputSuspended = true;
  state.awaitingRearm = true;
  neutralizeInputState(state);
  return true;
}