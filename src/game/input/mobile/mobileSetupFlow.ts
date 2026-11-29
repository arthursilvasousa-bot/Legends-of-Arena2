import type { PlayerSlot } from './types';

export type PhoneCountMode = 1 | 2;

export type SetupVisualPhase =
  | 'idle'
  | 'awaiting_connection'
  | 'awaiting_approval'
  | 'approving'
  | 'assigning'
  | 'connected'
  | 'expired'
  | 'rejected'
  | 'error'
  | 'disconnected';

export type PlayerLinkStatus =
  | 'unset'
  | 'waiting'
  | 'pending_approval'
  | 'assigning'
  | 'connected'
  | 'failed'
  | 'rejected';

export interface MobileSetupSnapshot {
  phoneCount: PhoneCountMode;
  stepIndex: 0 | 1;
  targetSlot: PlayerSlot;
  phase: SetupVisualPhase;
  p1: PlayerLinkStatus;
  p2: PlayerLinkStatus;
  lastMessage: string | null;
}

function defaultSnapshot(): MobileSetupSnapshot {
  return {
    phoneCount: 1,
    stepIndex: 0,
    targetSlot: 1,
    phase: 'idle',
    p1: 'unset',
    p2: 'unset',
    lastMessage: null,
  };
}

type SetupListener = (snap: MobileSetupSnapshot) => void;

export class MobileSetupFlow {
  private snap: MobileSetupSnapshot = defaultSnapshot();
  private readonly listeners = new Set<SetupListener>();
  private readonly usedRemotes = new Set<string>();

  subscribe(listener: SetupListener): () => void {
    this.listeners.add(listener);
    listener(this.snap);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): MobileSetupSnapshot {
    return { ...this.snap, p1: this.snap.p1, p2: this.snap.p2 };
  }

  private emit(): void {
    const s = this.getSnapshot();
    for (const l of this.listeners) l(s);
  }

  private patch(partial: Partial<MobileSetupSnapshot>): void {
    this.snap = { ...this.snap, ...partial };
    this.emit();
  }

  resetForTests(): void {
    this.snap = defaultSnapshot();
    this.usedRemotes.clear();
    this.emit();
  }

  setPhoneCount(count: PhoneCountMode, modeArcade: boolean): void {
    this.usedRemotes.clear();
    const target: PlayerSlot = count === 1 ? this.snap.targetSlot : 1;
    this.patch({
      phoneCount: count,
      stepIndex: 0,
      targetSlot: modeArcade ? 1 : target,
      phase: 'idle',
      p1: 'unset',
      p2: count === 2 && !modeArcade ? 'unset' : modeArcade ? 'unset' : 'unset',
      lastMessage: null,
    });
  }

  setOnePhoneTarget(slot: PlayerSlot): void {
    if (this.snap.phoneCount !== 1) return;
    this.patch({ targetSlot: slot });
  }

  startStep(targetSlot: PlayerSlot): void {
    const key: 'p1' | 'p2' = targetSlot === 2 ? 'p2' : 'p1';
    this.patch({
      targetSlot,
      phase: 'awaiting_connection',
      stepIndex: targetSlot === 2 ? 1 : 0,
      [key]: 'waiting',
      lastMessage: `Aguardando celular para P${targetSlot}…`,
    } as Partial<MobileSetupSnapshot>);
  }

  onPairCodeIssued(targetSlot: PlayerSlot): void {
    this.patch({
      targetSlot,
      phase: 'awaiting_connection',
      lastMessage: `QR ativo para P${targetSlot}.`,
    });
  }

  onPendingApproval(targetSlot: PlayerSlot, deviceLabel: string): void {
    const key: 'p1' | 'p2' = targetSlot === 2 ? 'p2' : 'p1';
    this.patch({
      phase: 'awaiting_approval',
      [key]: 'pending_approval',
      lastMessage: `Aprovação necessária: ${deviceLabel} → P${targetSlot}`,
    } as Partial<MobileSetupSnapshot>);
  }

  onApproving(targetSlot: PlayerSlot): void {
    const key: 'p1' | 'p2' = targetSlot === 2 ? 'p2' : 'p1';
    this.patch({
      phase: 'approving',
      [key]: 'assigning',
      lastMessage: `Aprovando P${targetSlot}…`,
    } as Partial<MobileSetupSnapshot>);
  }

  onAssigning(targetSlot: PlayerSlot): void {
    const key: 'p1' | 'p2' = targetSlot === 2 ? 'p2' : 'p1';
    this.patch({
      phase: 'assigning',
      [key]: 'assigning',
      lastMessage: `Atribuindo P${targetSlot}…`,
    } as Partial<MobileSetupSnapshot>);
  }

  onAssigned(targetSlot: PlayerSlot, remoteSessionId: string): boolean {
    if (this.usedRemotes.has(remoteSessionId)) {
      this.patch({ phase: 'error', lastMessage: 'Dispositivo já usado em outro jogador.' });
      return false;
    }
    this.usedRemotes.add(remoteSessionId);
    const key: 'p1' | 'p2' = targetSlot === 2 ? 'p2' : 'p1';
    this.patch({
      phase: 'connected',
      [key]: 'connected',
      lastMessage: `P${targetSlot} conectado.`,
    } as Partial<MobileSetupSnapshot>);
    return true;
  }

  onAssignFailed(targetSlot: PlayerSlot, reason: string): void {
    const key: 'p1' | 'p2' = targetSlot === 2 ? 'p2' : 'p1';
    this.patch({
      phase: 'error',
      [key]: 'failed',
      lastMessage: reason,
    } as Partial<MobileSetupSnapshot>);
  }

  onRejected(targetSlot: PlayerSlot): void {
    const key: 'p1' | 'p2' = targetSlot === 2 ? 'p2' : 'p1';
    this.patch({
      phase: 'rejected',
      [key]: 'rejected',
      lastMessage: `P${targetSlot}: pareamento rejeitado.`,
    } as Partial<MobileSetupSnapshot>);
  }

  shouldAdvanceToSecondPhone(modeArcade: boolean): boolean {
    return this.snap.phoneCount === 2 && !modeArcade && this.snap.stepIndex === 0 && this.snap.p1 === 'connected';
  }

  nextPhoneStep(): PlayerSlot | null {
    if (this.snap.phoneCount !== 2 || this.snap.stepIndex !== 0) return null;
    return 2;
  }

  cancelActiveStep(): void {
    this.patch({
      phase: 'idle',
      lastMessage: 'Configuração cancelada.',
      p1: this.snap.p1 === 'connected' ? 'connected' : 'unset',
      p2: this.snap.p2 === 'connected' ? 'connected' : 'unset',
    });
  }
}