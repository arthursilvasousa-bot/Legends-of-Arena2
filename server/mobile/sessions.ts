import { randomUUID } from 'node:crypto';
import type { InputRelayState } from './inputRelay';
import { createInputRelayState } from './inputRelay';

export type ConnectionRole = 'none' | 'host' | 'controller';

export interface ConnectionRecord {
  readonly connectionId: string;
  role: ConnectionRole;
  remoteSessionId: string | null;
  lastHeartbeatAt: number;
  connectedAt: number;
  remoteAddress: string | null;
  wsAlive: boolean;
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

  authorizeSession(remoteSessionId: string, connectionId: string): InputRelayState {
    let session = this.sessions.get(remoteSessionId);
    if (!session) {
      session = createInputRelayState(remoteSessionId);
      this.sessions.set(remoteSessionId, session);
    }
    session.authorized = true;
    const conn = this.connections.get(connectionId);
    if (conn) {
      conn.role = 'controller';
      conn.remoteSessionId = remoteSessionId;
    }
    return session;
  }

  assignSlot(remoteSessionId: string, slot: 1 | 2): 'ok' | 'CONFLICT' | 'UNKNOWN' {
    const session = this.sessions.get(remoteSessionId);
    if (!session || !session.authorized) return 'UNKNOWN';
    const otherSlot = this.slotToSession.get(slot);
    if (otherSlot && otherSlot !== remoteSessionId) return 'CONFLICT';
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
    session.held = { left: false, right: false, up: false, down: false, block: false, special3Held: false };
    session.edges = {
      punchPressed: false,
      kickPressed: false,
      grabPressed: false,
      special1Pressed: false,
      special2Pressed: false,
      special3Pressed: false,
      special4Pressed: false,
      pausePressed: false,
    };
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

  removeConnection(connectionId: string): void {
    const conn = this.connections.get(connectionId);
    if (conn?.remoteSessionId) {
      this.removeSession(conn.remoteSessionId);
    }
    if (this.hostConnectionId === connectionId) {
      this.hostConnectionId = null;
    }
    this.connections.delete(connectionId);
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