import type { PlayerSlot } from '../combatInputRouter';
import { MobileHostClient } from './mobileHostClient';
import { MobileInputBridge } from './mobileInputBridge';
import type { InputRelayPayload, MobileHostPublicState } from './types';
import { fetchMobileBootstrap } from './mobileBootstrap';
import { releaseAutoConnectLease, resetAutoConnectGuardForTests, tryAcquireAutoConnect } from './autoConnectGuard';
import { MobileSetupFlow, type MobileSetupSnapshot, type PhoneCountMode } from './mobileSetupFlow';
import { mobileCombatDiagnostics } from './mobileCombatDiagnostics';

let singleton: MobileHostSession | null = null;

export class MobileHostSession {
  readonly bridge = new MobileInputBridge();
  readonly client: MobileHostClient;
  readonly setup = new MobileSetupFlow();
  private lastIssuedForSlot: PlayerSlot | null = null;
  private arcadeMode = false;

  constructor() {
    this.client = new MobileHostClient({
      onInputRelay: (p) => this.handleRelay(p),
      onInputSuspended: (p) => {
        const slot = Number(p.slot) === 2 ? 2 : Number(p.slot) === 1 ? 1 : null;
        if (slot) {
          this.bridge.markSuspended(slot, Number(p.assignmentGeneration ?? 0));
        }
      },
      onInputNeutral: () => {},
      onSessionRecoveryPending: (p) => {
        const slot = Number(p.slot) === 2 ? 2 : Number(p.slot) === 1 ? 1 : null;
        if (slot) this.bridge.markTransportLost(slot);
      },
      onSessionRecoveryResumed: (p) => {
        const slot = Number(p.slot) === 2 ? 2 : Number(p.slot) === 1 ? 1 : null;
        const sid = String(p.remoteSessionId ?? '');
        const gen = Number(p.assignmentGeneration ?? 0);
        if (slot && sid && gen > 0) this.applyAssignmentFromHost(sid, slot, gen);
      },
      onSessionExpired: (p) => {
        const sid = String(p.remoteSessionId ?? '');
        const slot = this.bridge.getSlotForRemoteSession(sid);
        if (slot) this.bridge.clearSlot(slot, 'revoked');
      },
      onSessionClose: (p) => {
        if (String(p.reason ?? '') === 'host_socket_closed') {
          this.bridge.markHostDisconnected();
          return;
        }
        const reason = String(p.reason ?? '');
        if (reason === 'expired' || reason === 'revoked' || reason === 'host_disconnected') {
          const sid = String(p.remoteSessionId ?? '');
          if (!sid) return;
          const slot = this.bridge.getSlotForRemoteSession(sid);
          if (slot) this.bridge.clearSlot(slot, 'revoked');
          return;
        }
        const sid = String(p.remoteSessionId ?? '');
        if (!sid) return;
        const slot = this.bridge.getSlotForRemoteSession(sid);
        if (slot) this.bridge.markTransportLost(slot);
      },
      onAssignConfirmed: ({ remoteSessionId, slot, assignmentGeneration }) => {
        const ok = this.setup.onAssigned(slot, remoteSessionId);
        if (!ok) {
          this.client.revoke(remoteSessionId);
          this.setup.onAssignFailed(slot, 'Dispositivo já usado em outro jogador.');
          return;
        }
        this.applyAssignmentFromHost(remoteSessionId, slot, assignmentGeneration);
        if (this.setup.shouldAdvanceToSecondPhone(this.arcadeMode)) {
          const next = this.setup.nextPhoneStep();
          if (next) void this.beginPairingStep(next);
        }
      },
    });
    this.client.subscribe((state) => {
      if (state.phase === 'disconnected') {
        this.bridge.markHostDisconnected();
      }
      if (state.pairCode && state.pairExpiresAt) {
        const slot = state.pairAuthorizedSlot ?? this.lastIssuedForSlot ?? 1;
        this.setup.onPairCodeIssued(slot);
      }
    });
  }

  private handleRelay(p: Record<string, unknown>): void {
    const slot = p.slot === 2 ? 2 : p.slot === 1 ? 1 : null;
    if (!slot) return;
    const payload: InputRelayPayload = {
      remoteSessionId: String(p.remoteSessionId),
      slot,
      assignmentGeneration: Number(p.assignmentGeneration),
      seq: Number(p.seq),
      held: p.held as InputRelayPayload['held'],
      edges: p.edges as InputRelayPayload['edges'],
    };
    mobileCombatDiagnostics.noteHostRelay();
    this.bridge.touchTransportLiveness(slot);
    const ok = this.bridge.ingestRelay(payload);
    mobileCombatDiagnostics.noteCorrel(
      ok ? 'bridge.ingest_ok' : 'bridge.ingest_drop',
      slot,
      payload.seq,
      payload.assignmentGeneration,
      ok
    );
    if (!ok && import.meta.env?.DEV) {
      mobileCombatDiagnostics.logSnapshot('relay_drop slot=' + slot);
    }
  }

  connect(wsUrl: string, credential: string, httpMobileUrl: string): void {
    this.client.connect(wsUrl, credential, httpMobileUrl);
  }

  connectWithBootstrap(
    wsUrl: string,
    httpMobileUrl: string,
    bootstrapToken: string,
    hostInstanceId: string
  ): void {
    this.client.connectWithBootstrap(wsUrl, httpMobileUrl, bootstrapToken, hostInstanceId);
  }

  async autoConnectFromBootstrap(): Promise<'ok' | 'unavailable' | 'failed' | 'already'> {
    const phase = this.client.getState().phase;
    if (phase === 'authenticated' || phase === 'connecting' || phase === 'connected') {
      return 'already';
    }
    const payload = await fetchMobileBootstrap({ force: true });
    if (!payload) return 'unavailable';
    try {
      this.connectWithBootstrap(
        payload.wsLoopbackUrl,
        payload.mobilePageLanUrl ?? payload.mobilePageLoopbackUrl,
        payload.bootstrapToken,
        payload.hostInstanceId
      );
      return 'ok';
    } catch {
      return 'failed';
    }
  }

  async autoConnectOnceFromBootstrap(): Promise<'ok' | 'unavailable' | 'failed' | 'already' | 'skipped'> {
    const phase = this.client.getState().phase;
    if (phase === 'authenticated' || phase === 'connecting' || phase === 'connected') {
      return 'already';
    }
    if (!tryAcquireAutoConnect()) {
      return 'skipped';
    }
    try {
      return await this.autoConnectFromBootstrap();
    } finally {
      const after = this.client.getState().phase;
      if (after === 'disconnected' || after === 'error') {
        releaseAutoConnectLease();
      }
    }
  }

  disconnect(): void {
    releaseAutoConnectLease();
    this.client.disconnect();
    this.bridge.clearAll('host_lost');
    this.setup.cancelActiveStep();
  }

  configurePhoneCount(count: PhoneCountMode, arcade: boolean): void {
    this.arcadeMode = arcade;
    this.setup.setPhoneCount(count, arcade);
  }

  setOnePhoneSlot(slot: PlayerSlot): void {
    this.setup.setOnePhoneTarget(slot);
  }

  async beginPairingStep(slot: PlayerSlot): Promise<'ok' | 'not_ready'> {
    if (!this.client.isAuthenticated()) return 'not_ready';
    this.lastIssuedForSlot = slot;
    this.setup.startStep(slot);
    this.client.issuePairCode(slot);
    return 'ok';
  }

  cancelPairingStep(): void {
    this.client.cancelPairCode();
    this.setup.cancelActiveStep();
  }

  applyAssignmentFromHost(remoteSessionId: string, slot: PlayerSlot, assignmentGeneration: number): void {
    this.bridge.registerAssignment(slot, remoteSessionId, assignmentGeneration);
  }

  syncAssignmentsFromClient(): void {
    const state = this.client.getState();
    for (const ctrl of state.controllers) {
      if (ctrl.slot && ctrl.assignmentGeneration > 0) {
        this.bridge.registerAssignment(ctrl.slot, ctrl.remoteSessionId, ctrl.assignmentGeneration);
      }
    }
  }

  subscribeClient(listener: (state: MobileHostPublicState) => void): () => void {
    return this.client.subscribe(listener);
  }

  subscribeSetup(listener: (snap: MobileSetupSnapshot) => void): () => void {
    return this.setup.subscribe(listener);
  }
}

export function getMobileHostSession(): MobileHostSession {
  if (!singleton) singleton = new MobileHostSession();
  return singleton;
}

export function resetMobileHostSessionForTests(): void {
  singleton?.disconnect();
  singleton?.setup.resetForTests();
  singleton = null;
  resetAutoConnectGuardForTests();
}