/** DEV/test counters for MOB-BUG-012 tracing — no secrets, no per-frame logging. */
export type MobileCombatDiagSnapshot = {
  readonly relayAccepted: number;
  readonly relayDroppedNoSlot: number;
  readonly relayDroppedRearm: number;
  readonly relayDroppedSuspended: number;
  readonly relayDroppedStaleGen: number;
  readonly relayDroppedSeq: number;
  readonly relayDroppedHostLive: number;
  readonly consumeEmptyRearm: number;
  readonly consumeDelivered: number;
  readonly hostRelayReceived: number;
  readonly lastCorrel: {
    readonly stage: string;
    readonly slot: 1 | 2 | null;
    readonly seq: number | null;
    readonly generation: number | null;
    readonly ok: boolean;
  } | null;
  readonly lastDeliveredInput: {
    readonly slot: 1 | 2;
    readonly right: boolean;
    readonly left: boolean;
    readonly punchPressed: boolean;
    readonly block: boolean;
  } | null;
};

class MobileCombatDiagnostics {
  private relayAccepted = 0;
  private relayDroppedNoSlot = 0;
  private relayDroppedRearm = 0;
  private relayDroppedSuspended = 0;
  private relayDroppedStaleGen = 0;
  private relayDroppedSeq = 0;
  private relayDroppedHostLive = 0;
  private consumeEmptyRearm = 0;
  private consumeDelivered = 0;
  private hostRelayReceived = 0;
  private lastCorrel: MobileCombatDiagSnapshot['lastCorrel'] = null;
  private lastDeliveredInput: MobileCombatDiagSnapshot['lastDeliveredInput'] = null;

  noteHostRelay(): void {
    this.hostRelayReceived += 1;
  }

  noteCorrel(
    stage: string,
    slot: 1 | 2 | null,
    seq: number | null,
    generation: number | null,
    ok: boolean
  ): void {
    this.lastCorrel = { stage, slot, seq, generation, ok };
  }

  noteDeliveredInput(
    slot: 1 | 2,
    input: { right: boolean; left: boolean; punchPressed: boolean; block: boolean }
  ): void {
    this.lastDeliveredInput = { slot, ...input };
  }

  noteRelayAccepted(): void {
    this.relayAccepted += 1;
  }

  noteRelayDrop(
    reason: 'no_slot' | 'rearm' | 'suspended' | 'stale_gen' | 'seq' | 'host_live'
  ): void {
    switch (reason) {
      case 'no_slot':
        this.relayDroppedNoSlot += 1;
        break;
      case 'rearm':
        this.relayDroppedRearm += 1;
        break;
      case 'suspended':
        this.relayDroppedSuspended += 1;
        break;
      case 'stale_gen':
        this.relayDroppedStaleGen += 1;
        break;
      case 'seq':
        this.relayDroppedSeq += 1;
        break;
      case 'host_live':
        this.relayDroppedHostLive += 1;
        break;
    }
  }

  noteConsume(empty: boolean): void {
    if (empty) this.consumeEmptyRearm += 1;
    else this.consumeDelivered += 1;
  }

  snapshot(): MobileCombatDiagSnapshot {
    return {
      relayAccepted: this.relayAccepted,
      relayDroppedNoSlot: this.relayDroppedNoSlot,
      relayDroppedRearm: this.relayDroppedRearm,
      relayDroppedSuspended: this.relayDroppedSuspended,
      relayDroppedStaleGen: this.relayDroppedStaleGen,
      relayDroppedSeq: this.relayDroppedSeq,
      relayDroppedHostLive: this.relayDroppedHostLive,
      consumeEmptyRearm: this.consumeEmptyRearm,
      consumeDelivered: this.consumeDelivered,
      hostRelayReceived: this.hostRelayReceived,
      lastCorrel: this.lastCorrel,
      lastDeliveredInput: this.lastDeliveredInput,
    };
  }

  resetForTests(): void {
    this.relayAccepted = 0;
    this.relayDroppedNoSlot = 0;
    this.relayDroppedRearm = 0;
    this.relayDroppedSuspended = 0;
    this.relayDroppedStaleGen = 0;
    this.relayDroppedSeq = 0;
    this.relayDroppedHostLive = 0;
    this.consumeEmptyRearm = 0;
    this.consumeDelivered = 0;
    this.hostRelayReceived = 0;
    this.lastCorrel = null;
    this.lastDeliveredInput = null;
  }

  logSnapshot(label: string): void {
    const dev =
      typeof import.meta !== 'undefined' &&
      (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;
    if (!dev || typeof console === 'undefined' || !console.info) return;
    console.info('[mobile-combat]', label, this.snapshot());
  }
}

export const mobileCombatDiagnostics = new MobileCombatDiagnostics();