import { randomBytes, randomUUID } from 'node:crypto';
import type { Clock } from './configuration';

export interface PairCodeRecord {
  readonly code: string;
  readonly expiresAt: number;
}

export interface PendingPairRequest {
  readonly pendingId: string;
  readonly pairCode: string;
  readonly deviceLabel: string;
  readonly connectionId: string;
  readonly requestedAt: number;
  readonly codeExpiresAt: number;
  resolved: boolean;
}

export class PairingManager {
  private readonly clock: Clock;
  private readonly pairCodeTtlMs: number;
  private readonly maxAttempts: number;
  private readonly attemptWindowMs: number;
  private readonly maxPending: number;

  private activeCode: PairCodeRecord | null = null;
  private readonly pending = new Map<string, PendingPairRequest>();
  private readonly attemptsByConnection = new Map<string, { count: number; windowStart: number }>();
  private readonly attemptsByRemote = new Map<string, { count: number; windowStart: number }>();

  constructor(options: {
    clock: Clock;
    pairCodeTtlMs: number;
    maxAttempts: number;
    attemptWindowMs: number;
    maxPending: number;
  }) {
    this.clock = options.clock;
    this.pairCodeTtlMs = options.pairCodeTtlMs;
    this.maxAttempts = options.maxAttempts;
    this.attemptWindowMs = options.attemptWindowMs;
    this.maxPending = options.maxPending;
  }

  resetAll(): void {
    this.activeCode = null;
    this.pending.clear();
    this.attemptsByConnection.clear();
    this.attemptsByRemote.clear();
  }

  issueCode(): PairCodeRecord {
    const now = this.clock();
    const code = randomBytes(4).toString('hex').toUpperCase();
    this.activeCode = { code, expiresAt: now + this.pairCodeTtlMs };
    for (const [id, p] of this.pending) {
      if (p.pairCode !== code) this.pending.delete(id);
    }
    return this.activeCode;
  }

  getActiveCode(): PairCodeRecord | null {
    this.purgeExpired();
    return this.activeCode;
  }

  purgeExpired(): void {
    const now = this.clock();
    if (this.activeCode && this.activeCode.expiresAt <= now) {
      this.activeCode = null;
    }
    for (const [id, p] of this.pending) {
      if (p.codeExpiresAt <= now || p.resolved) this.pending.delete(id);
      else if (!this.activeCode || this.activeCode.code !== p.pairCode) this.pending.delete(id);
    }
    for (const [key, entry] of this.attemptsByConnection) {
      if (now - entry.windowStart > this.attemptWindowMs) this.attemptsByConnection.delete(key);
    }
    for (const [key, entry] of this.attemptsByRemote) {
      if (now - entry.windowStart > this.attemptWindowMs) this.attemptsByRemote.delete(key);
    }
  }

  private recordWindow(
    map: Map<string, { count: number; windowStart: number }>,
    key: string
  ): boolean {
    const now = this.clock();
    let entry = map.get(key);
    if (!entry || now - entry.windowStart > this.attemptWindowMs) {
      entry = { count: 0, windowStart: now };
    }
    entry.count += 1;
    map.set(key, entry);
    return entry.count <= this.maxAttempts;
  }

  recordAttempt(connectionId: string, remoteKey: string | null): boolean {
    const okConn = this.recordWindow(this.attemptsByConnection, connectionId);
    const okRemote = remoteKey ? this.recordWindow(this.attemptsByRemote, remoteKey) : true;
    return okConn && okRemote;
  }

  requestPair(
    pairCode: string,
    deviceLabel: string,
    connectionId: string
  ): { ok: true; pending: PendingPairRequest } | { ok: false; reason: 'EXPIRED' | 'INVALID' | 'PENDING_FULL' | 'DUPLICATE' } {
    this.purgeExpired();
    if (!this.activeCode || this.activeCode.code !== pairCode.toUpperCase()) {
      return { ok: false, reason: this.activeCode ? 'INVALID' : 'EXPIRED' };
    }
    if (this.pending.size >= this.maxPending) {
      return { ok: false, reason: 'PENDING_FULL' };
    }
    for (const p of this.pending.values()) {
      if (p.connectionId === connectionId) return { ok: false, reason: 'DUPLICATE' };
    }
    const pending: PendingPairRequest = {
      pendingId: randomUUID(),
      pairCode: pairCode.toUpperCase(),
      deviceLabel: deviceLabel.slice(0, 64),
      connectionId,
      requestedAt: this.clock(),
      codeExpiresAt: this.activeCode.expiresAt,
      resolved: false,
    };
    this.pending.set(pending.pendingId, pending);
    return { ok: true, pending };
  }

  resolve(
    pendingId: string,
    accept: boolean
  ): { ok: true; pending: PendingPairRequest } | { ok: false; reason: 'NOT_FOUND' | 'EXPIRED' | 'ALREADY_RESOLVED' } {
    const p = this.pending.get(pendingId);
    if (!p) return { ok: false, reason: 'NOT_FOUND' };
    if (p.resolved) return { ok: false, reason: 'ALREADY_RESOLVED' };
    const now = this.clock();
    if (now >= p.codeExpiresAt) {
      this.pending.delete(pendingId);
      return { ok: false, reason: 'EXPIRED' };
    }
    if (!this.activeCode || this.activeCode.code !== p.pairCode || this.activeCode.expiresAt <= now) {
      this.pending.delete(pendingId);
      return { ok: false, reason: 'EXPIRED' };
    }
    p.resolved = true;
    this.pending.delete(pendingId);
    if (accept) this.activeCode = null;
    return { ok: true, pending: p };
  }

  getPending(pendingId: string): PendingPairRequest | undefined {
    return this.pending.get(pendingId);
  }

  clearConnection(connectionId: string): void {
    for (const [id, p] of this.pending) {
      if (p.connectionId === connectionId) this.pending.delete(id);
    }
    this.attemptsByConnection.delete(connectionId);
  }
}