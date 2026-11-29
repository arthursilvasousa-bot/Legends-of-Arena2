import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatInputRouter } from './combatInputRouter';
import { MobileInputBridge } from './mobile/mobileInputBridge';
import { EMPTY_MOBILE_EDGES, EMPTY_MOBILE_HELD } from './mobile/types';

test('MOB-BUG-015: watchdog does not block canResume until pause menu opens', () => {
  let t = 0;
  const bridge = new MobileInputBridge({ clock: () => t });
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  router.onMatchBegin();
  router.applyMobileAssignment(1, 'm', 1);
  bridge.ingestRelay({
    remoteSessionId: 'm',
    slot: 1,
    assignmentGeneration: 1,
    seq: 0,
    held: EMPTY_MOBILE_HELD,
    edges: EMPTY_MOBILE_EDGES,
  });
  t = 600;
  bridge.runWatchdog(t);
  router.handleMobileBridgeEvent({ slot: 1, reason: 'watchdog' });
  assert.equal(router.canResume(), true);
  assert.equal(router.getRecoveryStatus().length, 0);
  router.setAssignmentAllowed(true);
  assert.equal(router.canResume(), false);
  assert.equal(router.getResumeBlockedReason().code, 'mobile_rearm');
});