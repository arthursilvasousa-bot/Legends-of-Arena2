import type { CombatInputRouter } from '../combatInputRouter';
import { getMobileHostSession } from './mobileHostSession';
import { mobileCombatDiagnostics } from './mobileCombatDiagnostics';

let combatRouterRef: CombatInputRouter | null = null;

export function registerCombatRouterForInspect(router: CombatInputRouter | null): void {
  combatRouterRef = router;
}

export type LoaMobileInspectSnapshot = {
  readonly host: {
    readonly phase: string;
    readonly controllerCount: number;
    readonly controllers: readonly {
      readonly remoteSessionIdPrefix: string;
      readonly slot: 1 | 2 | null;
      readonly assignmentGeneration: number;
    }[];
  };
  readonly router: {
    readonly p1Source: string;
    readonly p2Source: string;
    readonly combatActive: boolean;
    readonly canResume: boolean;
    readonly resumeBlocked: import('../combatInputRouter').ResumeBlockedReason;
    readonly recoveryPending: readonly { slot: 1 | 2; message: string }[];
    readonly pauseRequested: boolean;
    readonly lastResumeAttempt: {
      at: number;
      ok: boolean;
      blocked: import('../combatInputRouter').ResumeBlockedReason;
    } | null;
  } | null;
  readonly bridge: {
    readonly slot1: Record<string, unknown> | null;
    readonly slot2: Record<string, unknown> | null;
  };
  readonly diagnostics: ReturnType<typeof mobileCombatDiagnostics.snapshot>;
};

export function buildLoaMobileInspectSnapshot(): LoaMobileInspectSnapshot {
  const session = getMobileHostSession();
  const client = session.client.getState();
  const controllers = client.controllers.map((c) => ({
    remoteSessionIdPrefix: c.remoteSessionId.slice(0, 8),
    slot: c.slot,
    assignmentGeneration: c.assignmentGeneration,
  }));
  const router = combatRouterRef;
  let routerSnap: LoaMobileInspectSnapshot['router'] = null;
  if (router) {
    const a1 = router.getSlotAssignment(1);
    const a2 = router.getSlotAssignment(2);
    const view = router.getPublicView(null);
    routerSnap = {
      p1Source: a1.source,
      p2Source: a2.source,
      combatActive: router.isCombatActive(),
      canResume: view.canResume,
      resumeBlocked: view.resumeBlocked,
      recoveryPending: view.recoveryPending.map((r) => ({ slot: r.slot, message: r.message })),
      pauseRequested: router.isPauseRequested(),
      lastResumeAttempt: router.getLastResumeAttempt(),
    };
  }
  return {
    host: {
      phase: client.phase,
      controllerCount: controllers.length,
      controllers,
    },
    router: routerSnap,
    bridge: {
      slot1: session.bridge.inspectSlot(1),
      slot2: session.bridge.inspectSlot(2),
    },
    diagnostics: mobileCombatDiagnostics.snapshot(),
  };
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  (
    window as unknown as {
      __loaMobileInspect?: () => LoaMobileInspectSnapshot;
    }
  ).__loaMobileInspect = buildLoaMobileInspectSnapshot;
}