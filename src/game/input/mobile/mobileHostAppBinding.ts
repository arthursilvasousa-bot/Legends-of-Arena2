import type { CombatInputRouter } from '../combatInputRouter';
import { installNavigationHostLoop } from '../../navigation/navigationHostLoop';
import { getMobileHostSession } from './mobileHostSession';

let installed = false;
let combatRouter: CombatInputRouter | null = null;

/** Keeps host client ↔ bridge ↔ (optional) router in sync outside FightArena. */
export function installMobileHostAppBinding(): () => void {
  if (installed) return () => {};
  installed = true;
  const stopNavigation = installNavigationHostLoop();
  const session = getMobileHostSession();
  session.syncAssignmentsFromClient();

  const unsubClient = session.client.subscribe((snap) => {
    session.syncAssignmentsFromClient();
    const router = combatRouter;
    for (const ctrl of snap.controllers) {
      if (!ctrl.slot || ctrl.assignmentGeneration < 1) continue;
      session.applyAssignmentFromHost(ctrl.remoteSessionId, ctrl.slot, ctrl.assignmentGeneration);
      if (router) {
        router.applyMobileAssignment(ctrl.slot, ctrl.remoteSessionId, ctrl.assignmentGeneration);
        if (ctrl.transportConnected) {
          router.noteMobileTransportResumed(ctrl.slot, ctrl.remoteSessionId);
        }
      }
    }
  });

  const unsubBridge = session.bridge.subscribe((ev) => {
    combatRouter?.handleMobileBridgeEvent(ev);
  });

  return () => {
    stopNavigation();
    unsubClient();
    unsubBridge();
    installed = false;
    combatRouter = null;
  };
}

export function bindCombatInputRouterForMobileHost(router: CombatInputRouter | null): void {
  combatRouter = router;
  if (!router) return;
  const session = getMobileHostSession();
  session.syncAssignmentsFromClient();
  const snap = session.client.getState();
  for (const ctrl of snap.controllers) {
    if (ctrl.slot && ctrl.assignmentGeneration > 0) {
      router.applyMobileAssignment(ctrl.slot, ctrl.remoteSessionId, ctrl.assignmentGeneration);
    }
  }
}