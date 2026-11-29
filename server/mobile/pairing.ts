import { randomBytes, randomUUID } from 'node:crypto';
import type { Clock } from './configuration';

export type PairAuthState = 'available' | 'consumed' | 'cancelled' | 'expired';

export interface PairCodeRecord {
  readonly code: string;
  readonly expiresAt: number;
}

export interface PairAuthorizationRecord {
  readonly authorizationId: string;
  readonly code: string;
  readonly authorizedSlot: 1 | 2;
  readonly hostConnectionId: string;
  readonly expiresAt: number;
  state: PairAuthState;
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

export type AutoPairOk = {
  ok: true;
  authorizationId: string;
  authorizedSlot: 1 | 2;
  deviceLabel: string;
  connectionId: string;
  expiresAt: number;
};

export type AutoPairFail = {
  ok: false;
  reason: 'EXPIRED' | 'INVALID' | 'HOST_MISMATCH' | 'CONSUMED' | 'CANCELLED' | 'UNAVAILABLE';
};

export class PairingManager {
  private readonly clock: Clock;
  private readonly pairCodeTtlMs: number;
  private readonly maxAttempts: number;
  private readonly attemptWindowMs: number;
  private readonly maxPending: number;

  private activeCode: PairCodeRecord | null = null;
  private activeAuthorization: PairAuthorizationRecord | null = null;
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
    this.activeAuthorization = null;
    this.pending.clear();
    this.attemptsByConnection.clear();
    this.attemptsByRemote.clear();
  }

  cancelAuthorization(): void {
    if (this.activeAuthorization?.state === 'available') {
      this.activeAuthorization.state = 'cancelled';
    }
    this.activeAuthorization = null;
    this.activeCode = null;
  }

  issueAuthorizedCode(authorizedSlot: 1 | 2, hostConnectionId: string): {
    code: string;
    expiresAt: number;
    authorizationId: string;
    authorizedSlot: 1 | 2;
  } {
    if (this.activeAuthorization?.state === 'available') {
      this.activeAuthorization.state = 'cancelled';
    }
    const now = this.clock();
    const code = randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = now + this.pairCodeTtlMs;
    this.activeCode = { code, expiresAt };
    this.activeAuthorization = {
      authorizationId: randomUUID(),
      code,
      authorizedSlot,
      hostConnectionId,
      expiresAt,
      state: 'available',
    };
    for (const [id, p] of this.pending) {
      if (p.pairCode !== code) this.pending.delete(id);
    }
    return {
      code,
      expiresAt,
      authorizationId: this.activeAuthorization.authorizationId,
      authorizedSlot,
    };
  }

  getActiveAuthorization(): PairAuthorizationRecord | null {
    this.purgeExpired();
    return this.activeAuthorization;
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
    if (this.activeAuthorization) {
      if (this.activeAuthorization.expiresAt <= now && this.activeAuthorization.state === 'available') {
        this.activeAuthorization.state = 'expired';
        this.activeAuthorization = null;
        this.activeCode = null;
      } else if (
        this.activeAuthorization.state !== 'available' &&
        this.activeAuthorization.expiresAt <= now
      ) {
        this.activeAuthorization = null;
      }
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

  /**
   * Atomic single-use consume for QR-authorized auto pairing.
   */
  consumeAuthorizedPair(
    pairCode: string,
    hostConnectionId: string,
    deviceLabel: string,
    connectionId: string
  ): AutoPairOk | AutoPairFail {
    const upper = pairCode.toUpperCase();
    const now = this.clock();
    const auth = this.activeAuthorization;
    const codeRec = this.activeCode;
    if (auth && codeRec && auth.code === upper) {
      if (auth.state === 'consumed') return { ok: false, reason: 'CONSUMED' };
      if (auth.state === 'cancelled') return { ok: false, reason: 'CANCELLED' };
      if (auth.expiresAt <= now || auth.state === 'expired') {
        auth.state = 'expired';
        this.activeAuthorization = null;
        this.activeCode = null;
        return { ok: false, reason: 'EXPIRED' };
      }
    }
    this.purgeExpired();
    const liveAuth = this.activeAuthorization;
    const liveCode = this.activeCode;
    if (!liveAuth || !liveCode) {
      return { ok: false, reason: 'UNAVAILABLE' };
    }
    if (liveAuth.state === 'consumed') return { ok: false, reason: 'CONSUMED' };
    if (liveAuth.state === 'cancelled') return { ok: false, reason: 'CANCELLED' };
    if (liveAuth.state === 'expired' || liveAuth.expiresAt <= now) {
      liveAuth.state = 'expired';
      this.activeAuthorization = null;
      this.activeCode = null;
      return { ok: false, reason: 'EXPIRED' };
    }
    if (liveAuth.hostConnectionId !== hostConnectionId) {
      return { ok: false, reason: 'HOST_MISMATCH' };
    }
    if (liveAuth.code !== upper || liveCode.code !== upper) {
      return { ok: false, reason: liveAuth.code === upper ? 'INVALID' : 'INVALID' };
    }
    liveAuth.state = 'consumed';
    const out: AutoPairOk = {
      ok: true,
      authorizationId: liveAuth.authorizationId,
      authorizedSlot: liveAuth.authorizedSlot,
      deviceLabel: deviceLabel.slice(0, 64),
      connectionId,
      expiresAt: liveAuth.expiresAt,
    };
    this.activeCode = null;
    this.activeAuthorization = null;
    return out;
  }

  /** Legacy helper for tests that still call issueCode() without slot. */
  issueCode(): PairCodeRecord {
    const issued = this.issueAuthorizedCode(1, 'legacy-test-host');
    return { code: issued.code, expiresAt: issued.expiresAt };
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

  clearConnection(connectionId: string): void {
    for (const [id, p] of this.pending) {
      if (p.connectionId === connectionId) this.pending.delete(id);
    }
    this.attemptsByConnection.delete(connectionId);
  }
}