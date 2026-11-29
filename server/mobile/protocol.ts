import { PROTOCOL_VERSION } from './configuration';

export const PROTOCOL_NAME = 'legends_arena_mobile_v1' as const;

export type MessageType =
  | 'host.register'
  | 'host.ack'
  | 'host.pair.code.issue'
  | 'host.pair.code.issued'
  | 'host.pair.resolve'
  | 'pair.request'
  | 'pair.pending'
  | 'pair.auto_assigned'
  | 'pair.rejected'
  | 'pair.accepted'
  | 'host.pair.code.cancel'
  | 'assign.slot'
  | 'assign.confirmed'
  | 'assign.revoke'
  | 'assign.revoked'
  | 'input.frame'
  | 'input.relay'
  | 'input.neutral'
  | 'input.suspended'
  | 'heartbeat.ping'
  | 'heartbeat.pong'
  | 'session.close'
  | 'session.recover.request'
  | 'session.recover.accepted'
  | 'session.recover.rejected'
  | 'session.recovery.pending'
  | 'session.recovery.resumed'
  | 'session.expired'
  | 'error';

export interface WireEnvelope {
  v: number;
  type: MessageType;
  id: string;
  payload: Record<string, unknown>;
}

export interface MobileHeldState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  block: boolean;
  special3Held: boolean;
}

export interface MobileEdgeState {
  punchPressed: boolean;
  kickPressed: boolean;
  grabPressed: boolean;
  special1Pressed: boolean;
  special2Pressed: boolean;
  special3Pressed: boolean;
  special4Pressed: boolean;
  pausePressed: boolean;
  confirmPressed: boolean;
  backPressed: boolean;
  selectPressed: boolean;
  startPressed: boolean;
  openMenuPressed: boolean;
}

export const EMPTY_HELD: MobileHeldState = Object.freeze({
  left: false,
  right: false,
  up: false,
  down: false,
  block: false,
  special3Held: false,
});

export const EMPTY_EDGES: MobileEdgeState = Object.freeze({
  punchPressed: false,
  kickPressed: false,
  grabPressed: false,
  special1Pressed: false,
  special2Pressed: false,
  special3Pressed: false,
  special4Pressed: false,
  pausePressed: false,
  confirmPressed: false,
  backPressed: false,
  selectPressed: false,
  startPressed: false,
  openMenuPressed: false,
});

export function createEnvelope(
  type: MessageType,
  id: string,
  payload: Record<string, unknown>
): WireEnvelope {
  return { v: PROTOCOL_VERSION, type, id, payload };
}

export function parseJsonMessage(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false };
  }
}