import { randomBytes } from 'node:crypto';

export interface BootstrapRecord {
  readonly token: string;
  readonly hostInstanceId: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly clientIp: string;
  consumed: boolean;
}

export interface HostBootstrapPublicView {
  bootstrapToken: string;
  hostInstanceId: string;
  expiresAt: number;
  wsLoopbackUrl: string;
  wsLanUrl: string | null;
  mobilePageLoopbackUrl: string;
  mobilePageLanUrl: string | null;
  mobilePort: number;
  lanIPv4: string | null;
}

export class HostBootstrapService {
  private readonly clock: () => number;
  private readonly ttlMs: number;
  private readonly tokens = new Map<string, BootstrapRecord>();

  constructor(options?: { clock?: () => number; ttlMs?: number }) {
    this.clock = options?.clock ?? (() => Date.now());
    this.ttlMs = options?.ttlMs ?? 120_000;
  }

  purge(): void {
    const now = this.clock();
    for (const [k, v] of this.tokens) {
      if (v.expiresAt <= now || v.consumed) this.tokens.delete(k);
    }
  }

  issueLoopback(clientIp: string): HostBootstrapPublicView {
    this.purge();
    const token = randomBytes(24).toString('base64url');
    const hostInstanceId = randomBytes(12).toString('hex');
    const now = this.clock();
    const record: BootstrapRecord = {
      token,
      hostInstanceId,
      issuedAt: now,
      expiresAt: now + this.ttlMs,
      clientIp,
      consumed: false,
    };
    this.tokens.set(token, record);
    return {
      bootstrapToken: token,
      hostInstanceId,
      expiresAt: record.expiresAt,
      wsLoopbackUrl: '',
      wsLanUrl: null,
      mobilePageLoopbackUrl: '',
      mobilePageLanUrl: null,
      mobilePort: 0,
      lanIPv4: null,
    };
  }

  consume(token: string, hostInstanceId: string, clientIp: string): boolean {
    this.purge();
    const rec = this.tokens.get(token);
    if (!rec || rec.consumed) return false;
    if (rec.expiresAt <= this.clock()) {
      this.tokens.delete(token);
      return false;
    }
    if (rec.hostInstanceId !== hostInstanceId) return false;
    if (rec.clientIp !== clientIp) return false;
    rec.consumed = true;
    this.tokens.delete(token);
    return true;
  }
}