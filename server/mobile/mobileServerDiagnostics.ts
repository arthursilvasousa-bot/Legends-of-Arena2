export type MobileServerDiagSnapshot = {
  readonly enabled: boolean;
  readonly connections: {
    readonly hostRegistered: boolean;
    readonly controllerCount: number;
    readonly anonymousCount: number;
  };
  readonly sessions: {
    readonly authorized: number;
    readonly assignedSlots: readonly { slot: 1 | 2; remoteSessionIdPrefix: string }[];
  };
  readonly inputFrames: {
    readonly received: number;
    readonly accepted: number;
    readonly rejected: number;
    readonly relaysToHost: number;
    readonly firstNeutral: boolean;
    readonly inputTimeouts: number;
    readonly rejectByCode: Readonly<Record<string, number>>;
    readonly lastRejectCode: string | null;
    readonly lastValid: {
      readonly slot: 1 | 2 | null;
      readonly seq: number | null;
      readonly generationExpected: number | null;
      readonly generationReceived: number | null;
    };
    readonly lastRelay: {
      readonly slot: 1 | 2 | null;
      readonly seq: number | null;
      readonly generation: number | null;
    };
  };
  readonly recovery: {
    readonly pending: number;
    readonly attempts: number;
    readonly accepted: number;
    readonly rejected: number;
    readonly expired: number;
    readonly revoked: number;
    readonly credentialsIssued: number;
  };
};

export class MobileServerDiagnostics {
  private enabled = false;
  private hostRegistered = false;
  private controllerCount = 0;
  private anonymousCount = 0;
  private authorized = 0;
  private assignedSlots: { slot: 1 | 2; remoteSessionIdPrefix: string }[] = [];
  private framesReceived = 0;
  private framesAccepted = 0;
  private framesRejected = 0;
  private relaysToHost = 0;
  private firstNeutral = false;
  private inputTimeouts = 0;
  private readonly rejectByCode = new Map<string, number>();
  private lastRejectCode: string | null = null;
  private lastValidSlot: 1 | 2 | null = null;
  private lastValidSeq: number | null = null;
  private lastGenExpected: number | null = null;
  private lastGenReceived: number | null = null;
  private lastRelaySlot: 1 | 2 | null = null;
  private lastRelaySeq: number | null = null;
  private lastRelayGen: number | null = null;
  private recoveryPending = 0;
  private recoveryAttempts = 0;
  private recoveryAccepted = 0;
  private recoveryRejected = 0;
  private recoveryExpired = 0;
  private recoveryRevoked = 0;
  private recoveryCredentialsIssued = 0;

  setEnabled(on: boolean): void {
    this.enabled = on;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setHostRegistered(on: boolean): void {
    this.hostRegistered = on;
  }

  setConnectionCounts(controllers: number, anonymous: number): void {
    this.controllerCount = controllers;
    this.anonymousCount = anonymous;
  }

  setSessionStats(
    authorized: number,
    slots: { slot: 1 | 2; remoteSessionId: string }[]
  ): void {
    this.authorized = authorized;
    this.assignedSlots = slots.map((s) => ({
      slot: s.slot,
      remoteSessionIdPrefix: s.remoteSessionId.slice(0, 8),
    }));
  }

  noteFrameReceived(): void {
    if (!this.enabled) return;
    this.framesReceived += 1;
  }

  noteFrameReject(code: string, genExpected: number | null, genReceived: number | null): void {
    if (!this.enabled) return;
    this.framesRejected += 1;
    this.lastRejectCode = code;
    this.lastGenExpected = genExpected;
    this.lastGenReceived = genReceived;
    this.rejectByCode.set(code, (this.rejectByCode.get(code) ?? 0) + 1);
  }

  noteFrameAccepted(slot: 1 | 2, seq: number, generation: number, wasNeutral: boolean): void {
    if (!this.enabled) return;
    this.framesAccepted += 1;
    this.lastValidSlot = slot;
    this.lastValidSeq = seq;
    this.lastGenExpected = generation;
    this.lastGenReceived = generation;
    if (wasNeutral) this.firstNeutral = true;
  }

  noteRelay(slot: 1 | 2, seq: number, generation: number): void {
    if (!this.enabled) return;
    this.relaysToHost += 1;
    this.lastRelaySlot = slot;
    this.lastRelaySeq = seq;
    this.lastRelayGen = generation;
  }

  noteInputTimeout(): void {
    if (!this.enabled) return;
    this.inputTimeouts += 1;
  }

  noteRecoveryPending(): void {
    if (!this.enabled) return;
    this.recoveryPending += 1;
  }

  noteRecoveryAttempt(): void {
    if (!this.enabled) return;
    this.recoveryAttempts += 1;
  }

  noteRecoveryAccepted(): void {
    if (!this.enabled) return;
    this.recoveryAccepted += 1;
  }

  noteRecoveryRejected(): void {
    if (!this.enabled) return;
    this.recoveryRejected += 1;
  }

  noteRecoveryExpired(): void {
    if (!this.enabled) return;
    this.recoveryExpired += 1;
  }

  noteRecoveryRevoked(): void {
    if (!this.enabled) return;
    this.recoveryRevoked += 1;
  }

  noteRecoveryCredentialIssued(): void {
    if (!this.enabled) return;
    this.recoveryCredentialsIssued += 1;
  }

  snapshot(): MobileServerDiagSnapshot {
    const rejectByCode: Record<string, number> = {};
    for (const [k, v] of this.rejectByCode) rejectByCode[k] = v;
    return {
      enabled: this.enabled,
      connections: {
        hostRegistered: this.hostRegistered,
        controllerCount: this.controllerCount,
        anonymousCount: this.anonymousCount,
      },
      sessions: {
        authorized: this.authorized,
        assignedSlots: [...this.assignedSlots],
      },
      inputFrames: {
        received: this.framesReceived,
        accepted: this.framesAccepted,
        rejected: this.framesRejected,
        relaysToHost: this.relaysToHost,
        firstNeutral: this.firstNeutral,
        inputTimeouts: this.inputTimeouts,
        rejectByCode,
        lastRejectCode: this.lastRejectCode,
        lastValid: {
          slot: this.lastValidSlot,
          seq: this.lastValidSeq,
          generationExpected: this.lastGenExpected,
          generationReceived: this.lastGenReceived,
        },
        lastRelay: {
          slot: this.lastRelaySlot,
          seq: this.lastRelaySeq,
          generation: this.lastRelayGen,
        },
      },
      recovery: {
        pending: this.recoveryPending,
        attempts: this.recoveryAttempts,
        accepted: this.recoveryAccepted,
        rejected: this.recoveryRejected,
        expired: this.recoveryExpired,
        revoked: this.recoveryRevoked,
        credentialsIssued: this.recoveryCredentialsIssued,
      },
    };
  }

  resetForTests(): void {
    this.hostRegistered = false;
    this.controllerCount = 0;
    this.anonymousCount = 0;
    this.authorized = 0;
    this.assignedSlots = [];
    this.framesReceived = 0;
    this.framesAccepted = 0;
    this.framesRejected = 0;
    this.relaysToHost = 0;
    this.firstNeutral = false;
    this.inputTimeouts = 0;
    this.rejectByCode.clear();
    this.lastRejectCode = null;
    this.lastValidSlot = null;
    this.lastValidSeq = null;
    this.lastGenExpected = null;
    this.lastGenReceived = null;
    this.lastRelaySlot = null;
    this.lastRelaySeq = null;
    this.lastRelayGen = null;
    this.recoveryPending = 0;
    this.recoveryAttempts = 0;
    this.recoveryAccepted = 0;
    this.recoveryRejected = 0;
    this.recoveryExpired = 0;
    this.recoveryRevoked = 0;
    this.recoveryCredentialsIssued = 0;
  }
}

export const mobileServerDiagnostics = new MobileServerDiagnostics();