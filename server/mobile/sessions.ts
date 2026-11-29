import { randomUUID } from 'node:crypto';
import type { InputRelayState } from './inputRelay';
import { createInputRelayState } from './inputRelay';
import { EMPTY_EDGES } from './protocol';
import { digestRecoveryCredential, issueRecoveryCredential } from './recoveryCredentials';

export type ConnectionRole = 'none' | 'host' | 'pairing' | 'controller';

export interface ConnectionRecord {
  readonly connectionId: string;
  role: ConnectionRole;
  remoteSessionId: string | null;
  lastHeartbeatAt: number;
  connectedAt: number;
  remoteAddress: string | null;
  wsAlive: boolean;
  missedTransportPings: number;
}

export class SessionManager {
  private readonly connections = new Map<string, ConnectionRecord>();
  private readonly sessions = new Map<string, InputRelayState>();
  private hostConnectionId: string | null = null;
  private readonly slotToSession = new Map<1 | 2, string>();

  createConnection(connectionId: string, remoteAddress: string | null = null, connectedAt = 0): ConnectionRecord {
    const rec: ConnectionRecord = {
      connectionId,
      role: 'none',
      remoteSessionId: null,
      lastHeartbeatAt: connectedAt,
      connectedAt,
      remoteAddress,
      wsAlive: true,
      missedTransportPings: 0,
    };
    this.connections.set(connectionId, rec);
    return rec;
  }

  getConnection(id: string): ConnectionRecord | undefined {
    return this.connections.get(id);
  }

  setHost(connectionId: string): boolean {
    if (this.hostConnectionId && this.hostConnectionId !== connectionId) return false;
    const rec = this.connections.get(connectionId);
    if (!rec) return false;
    rec.role = 'host';
    this.hostConnectionId = connectionId;
    return true;
  }

  getHostConnectionId(): string | null {
    return this.hostConnectionId;
  }

  clearHost(): void {
    this.hostConnectionId = null;
  }

  markPairingAwaitingApproval(connectionId: string): void {
    const rec = this.connections.get(connectionId);
    if (!rec) return;
    rec.role = 'pairing';
  }

  authorizeSession(remoteSessionId: string, connectionId: string): InputRelayState {
    let session = this.sessions.get(remoteSessionId);
    if (!session) {
      session = createInputRelayState(remoteSessionId);
      this.sessions.set(remoteSessionId, session);
    }
    session.authorized = true;
    session.transportConnected = true;
    session.recoveryReservedUntil = null;
    const conn = this.connections.get(connectionId);
    if (conn) {
      conn.role = 'controller';
      conn.remoteSessionId = remoteSessionId;
    }
    return session;
  }

  assignSlot(
    remoteSessionId: string,
    slot: 1 | 2,
    now = 0
  ): 'ok' | 'CONFLICT' | 'UNKNOWN' | 'RESERVED' {
    const session = this.sessions.get(remoteSessionId);
    if (!session || !session.authorized) return 'UNKNOWN';
    const otherSlot = this.slotToSession.get(slot);
    if (otherSlot && otherSlot !== remoteSessionId) {
      const other = this.sessions.get(otherSlot);
      if (
        other &&
        other.recoveryReservedUntil !== null &&
        other.recoveryReservedUntil > now &&
        !other.transportConnected
      ) {
        return 'RESERVED';
      }
      return 'CONFLICT';
    }
    if (session.assignedSlot && session.assignedSlot !== slot) return 'CONFLICT';
    if (session.assignedSlot === slot) return 'ok';
    for (const [s, id] of this.slotToSession) {
      if (id === remoteSessionId && s !== slot) this.slotToSession.delete(s);
    }
    session.assignedSlot = slot;
    this.slotToSession.set(slot, remoteSessionId);
    return 'ok';
  }

  revokeSession(remoteSessionId: string): boolean {
    const session = this.sessions.get(remoteSessionId);
    if (!session) return false;
    if (session.assignedSlot) this.slotToSession.delete(session.assignedSlot);
    session.assignedSlot = null;
    session.authorized = false;
    session.inputSuspended = false;
    session.assignmentGeneration = 0;
    session.awaitingRearm = false;
    session.lastSeq = -1;
    session.transportConnected = false;
    session.recoveryReservedUntil = null;
    session.recoveryCredentialDigest = null;
    session.recoveryAttemptCount = 0;
    session.held = { left: false, right: false, up: false, down: false, block: false, special3Held: false };
    session.edges = { ...EMPTY_EDGES };
    return true;
  }

  removeSession(remoteSessionId: string): void {
    const session = this.sessions.get(remoteSessionId);
    if (session?.assignedSlot) this.slotToSession.delete(session.assignedSlot);
    this.sessions.delete(remoteSessionId);
    for (const conn of this.connections.values()) {
      if (conn.remoteSessionId === remoteSessionId) {
        conn.remoteSessionId = null;
        conn.role = 'none';
      }
    }
  }

  detachControllerConnection(connectionId: string): void {
    const conn = this.connections.get(connectionId);
    if (!conn?.remoteSessionId) return;
    const session = this.sessions.get(conn.remoteSessionId);
    if (session) session.transportConnected = false;
    conn.remoteSessionId = null;
    conn.role = 'none';
  }

  removeConnection(connectionId: string): void {
    const conn = this.connections.get(connectionId);
    if (conn?.role === 'controller' && conn.remoteSessionId) {
      this.detachControllerConnection(connectionId);
    }
    if (this.hostConnectionId === connectionId) {
      this.hostConnectionId = null;
    }
    this.connections.delete(connectionId);
  }

  beginTransportLoss(remoteSessionId: string, now: number, reserveMs: number): void {
    const session = this.sessions.get(remoteSessionId);
    if (!session) return;
    session.transportConnected = false;
    if (session.recoveryReservedUntil === null) {
      session.recoveryReservedUntil = now + reserveMs;
    }
    session.inputSuspended = true;
    session.awaitingRearm = true;
  }

  noteRecoveryAttempt(remoteSessionId: string): void {
    const session = this.sessions.get(remoteSessionId);
    if (session) session.recoveryAttemptCount += 1;
  }

  rotateRecoveryCredential(remoteSessionId: string): string | null {
    const session = this.sessions.get(remoteSessionId);
    if (!session) return null;
    const token = issueRecoveryCredential();
    session.recoveryCredentialDigest = digestRecoveryCredential(token);
    return token;
  }

  clearRecoveryCredential(remoteSessionId: string): void {
    const session = this.sessions.get(remoteSessionId);
    if (!session) return;
    session.recoveryCredentialDigest = null;
  }

  listExpiredRecoveries(now: number): string[] {
    const out: string[] = [];
    for (const session of this.sessions.values()) {
      if (
        !session.transportConnected &&
        session.authorized &&
        session.recoveryReservedUntil !== null &&
        session.recoveryReservedUntil <= now
      ) {
        out.push(session.remoteSessionId);
      }
    }
    return out;
  }

  findControllerConnectionId(remoteSessionId: string): string | null {
    for (const [id, conn] of this.connections) {
      if (conn.role === 'controller' && conn.remoteSessionId === remoteSessionId) return id;
    }
    return null;
  }

  getSession(remoteSessionId: string): InputRelayState | undefined {
    return this.sessions.get(remoteSessionId);
  }

  createRemoteSessionId(): string {
    return randomUUID();
  }

  connectionCount(): number {
    return this.connections.size;
  }

  getSlotSessionId(slot: 1 | 2): string | null {
    return this.slotToSession.get(slot) ?? null;
  }

  getAllSessions(): InputRelayState[] {
    return [...this.sessions.values()];
  }
}