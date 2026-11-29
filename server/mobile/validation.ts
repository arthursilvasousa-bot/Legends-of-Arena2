import type { WireEnvelope } from './protocol';
import { PROTOCOL_VERSION } from './configuration';

export type ErrorCode =
  | 'INVALID_JSON'
  | 'PROTOCOL_VERSION'
  | 'UNKNOWN_TYPE'
  | 'INVALID_PAYLOAD'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'PAIR_EXPIRED'
  | 'PAIR_INVALID'
  | 'RATE_LIMIT'
  | 'MESSAGE_TOO_LARGE'
  | 'ASSIGN_CONFLICT'
  | 'NOT_ASSIGNED'
  | 'INPUT_SUSPENDED'
  | 'SEQ_DUPLICATE'
  | 'SEQ_STALE'
  | 'HOST_UNAVAILABLE'
  | 'GEN_MISMATCH'
  | 'REARM_REQUIRED'
  | 'PAIR_DUPLICATE'
  | 'RECOVERY_EXPIRED'
  | 'RECOVERY_INVALID'
  | 'SLOT_RESERVED';

const HOST_TYPES = new Set([
  'host.register',
  'host.pair.code.issue',
  'host.pair.code.cancel',
  'host.pair.resolve',
  'assign.slot',
  'assign.revoke',
  'heartbeat.pong',
]);

const CONTROLLER_TYPES = new Set([
  'pair.request',
  'input.frame',
  'heartbeat.ping',
  'session.recover.request',
]);

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validateEnvelope(value: unknown): { ok: true; envelope: WireEnvelope } | { ok: false; code: ErrorCode } {
  if (!isRecord(value)) return { ok: false, code: 'INVALID_PAYLOAD' };
  if (value.v !== PROTOCOL_VERSION) return { ok: false, code: 'PROTOCOL_VERSION' };
  if (typeof value.type !== 'string' || typeof value.id !== 'string' || !isRecord(value.payload)) {
    return { ok: false, code: 'INVALID_PAYLOAD' };
  }
  return {
    ok: true,
    envelope: {
      v: PROTOCOL_VERSION,
      type: value.type as WireEnvelope['type'],
      id: value.id,
      payload: value.payload,
    },
  };
}

export function hostMessageAllowed(type: string): boolean {
  return HOST_TYPES.has(type);
}

export function controllerMessageAllowed(type: string): boolean {
  return CONTROLLER_TYPES.has(type);
}

export function validateHostRegister(payload: Record<string, unknown>): boolean {
  if (typeof payload.hostInstanceId !== 'string' || !payload.hostInstanceId) return false;
  const hasCredential = typeof payload.credential === 'string' && payload.credential.length > 0;
  const hasBootstrap =
    typeof payload.bootstrapToken === 'string' &&
    payload.bootstrapToken.length >= 16 &&
    !payload.credential;
  return hasCredential || hasBootstrap;
}

export function validatePairCodeIssue(payload: Record<string, unknown>): boolean {
  const slot = payload.authorizedSlot;
  return slot === 1 || slot === 2;
}

export function validatePairRequest(payload: Record<string, unknown>): boolean {
  return typeof payload.pairCode === 'string' && payload.pairCode.length >= 4 && payload.pairCode.length <= 12;
}

export function validatePairResolve(payload: Record<string, unknown>): boolean {
  return (
    typeof payload.pendingId === 'string' &&
    typeof payload.accept === 'boolean'
  );
}

export function validateAssignSlot(payload: Record<string, unknown>): boolean {
  const slot = payload.slot;
  return typeof payload.remoteSessionId === 'string' && (slot === 1 || slot === 2);
}

export function validateAssignRevoke(payload: Record<string, unknown>): boolean {
  return typeof payload.remoteSessionId === 'string';
}

function boolField(obj: Record<string, unknown>, key: string): boolean | null {
  const v = obj[key];
  if (typeof v !== 'boolean') return null;
  return v;
}

export function parseHeld(payload: Record<string, unknown>): Record<string, boolean> | null {
  if (!isRecord(payload.held)) return null;
  const h = payload.held;
  const keys = ['left', 'right', 'up', 'down', 'block', 'special3Held'] as const;
  const out: Record<string, boolean> = {};
  for (const k of keys) {
    const b = boolField(h, k);
    if (b === null) return null;
    out[k] = b;
  }
  return out;
}

const COMBAT_EDGE_KEYS = [
  'punchPressed',
  'kickPressed',
  'grabPressed',
  'special1Pressed',
  'special2Pressed',
  'special3Pressed',
  'special4Pressed',
  'pausePressed',
] as const;

const NAV_EDGE_KEYS = [
  'confirmPressed',
  'backPressed',
  'selectPressed',
  'startPressed',
  'openMenuPressed',
] as const;

export function parseEdges(payload: Record<string, unknown>): Record<string, boolean> | null {
  if (!isRecord(payload.edges)) return null;
  const e = payload.edges;
  const out: Record<string, boolean> = {};
  for (const k of COMBAT_EDGE_KEYS) {
    const b = boolField(e, k);
    if (b === null) return null;
    out[k] = b;
  }
  for (const k of NAV_EDGE_KEYS) {
    const b = boolField(e, k);
    out[k] = b === null ? false : b;
  }
  return out;
}

export function parseAssignmentGeneration(payload: Record<string, unknown>): number | null {
  const g = payload.assignmentGeneration;
  if (typeof g !== 'number' || !Number.isInteger(g) || g < 1 || !Number.isSafeInteger(g)) return null;
  return g;
}

export function validateSessionRecoverRequest(payload: Record<string, unknown>): boolean {
  return (
    typeof payload.remoteSessionId === 'string' &&
    payload.remoteSessionId.length >= 8 &&
    typeof payload.recoveryCredential === 'string' &&
    payload.recoveryCredential.length >= 16
  );
}

export function validateInputFrame(payload: Record<string, unknown>): boolean {
  if (typeof payload.seq !== 'number' || !Number.isInteger(payload.seq) || payload.seq < 0 || !Number.isSafeInteger(payload.seq)) {
    return false;
  }
  if (parseAssignmentGeneration(payload) === null) return false;
  return parseHeld(payload) !== null && parseEdges(payload) !== null;
}

export function normalizeHeldOpposite(held: Record<string, boolean>): Record<string, boolean> {
  const next = { ...held };
  if (next.left && next.right) {
    next.left = false;
    next.right = false;
  }
  if (next.up && next.down) {
    next.up = false;
    next.down = false;
  }
  return next;
}