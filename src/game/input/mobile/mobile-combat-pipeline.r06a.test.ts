import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatchState, createEmptyInput, stepMatch } from '../../combatEngine';
import { CombatInputRouter } from '../combatInputRouter';
import { MobileInputBridge } from './mobileInputBridge';
import { EMPTY_MOBILE_EDGES, EMPTY_MOBILE_HELD } from './types';
import { mobileCombatDiagnostics } from './mobileCombatDiagnostics';

function armMobileP1(
  bridge: MobileInputBridge,
  router: CombatInputRouter,
  sessionId = 'phone-p1',
  gen = 1
): void {
  router.applyMobileAssignment(1, sessionId, gen);
  assert.ok(
    bridge.ingestRelay({
      remoteSessionId: sessionId,
      slot: 1,
      assignmentGeneration: gen,
      seq: 0,
      held: EMPTY_MOBILE_HELD,
      edges: EMPTY_MOBILE_EDGES,
    })
  );
}

test('MOB-BUG-012: onMatchBegin does not rearm host after pre-fight pairing', () => {
  mobileCombatDiagnostics.resetForTests();
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  armMobileP1(bridge, router);
  assert.ok(
    bridge.ingestRelay({
      remoteSessionId: 'phone-p1',
      slot: 1,
      assignmentGeneration: 1,
      seq: 1,
      held: { ...EMPTY_MOBILE_HELD, right: true },
      edges: EMPTY_MOBILE_EDGES,
    })
  );
  router.onMatchBegin();
  router.applyMobileAssignment(1, 'phone-p1', 1);
  assert.ok(
    bridge.ingestRelay({
      remoteSessionId: 'phone-p1',
      slot: 1,
      assignmentGeneration: 1,
      seq: 2,
      held: { ...EMPTY_MOBILE_HELD, right: true },
      edges: EMPTY_MOBILE_EDGES,
    })
  );
  const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(input.right, true);
  const snap = mobileCombatDiagnostics.snapshot();
  assert.equal(snap.relayDroppedRearm, 0);
  assert.ok(snap.consumeDelivered >= 1);
});

test('right command moves P1 in stepMatch via mobile router path', () => {
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  router.onMatchBegin();
  armMobileP1(bridge, router);
  bridge.ingestRelay({
    remoteSessionId: 'phone-p1',
    slot: 1,
    assignmentGeneration: 1,
    seq: 1,
    held: { ...EMPTY_MOBILE_HELD, right: true },
    edges: EMPTY_MOBILE_EDGES,
  });
  const p1Input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(p1Input.right, true);
  const state = createMatchState('ninja', 'ninja', 'shadow_temple', 'versus', 'normal', true);
  state.roundPhase = 'fighting';
  const x0 = state.f1.x;
  for (let i = 0; i < 3; i += 1) {
    stepMatch(state, p1Input, createEmptyInput(), 1 / 60);
  }
  assert.ok(state.f1.x > x0);
});

test('punch edge consumed once; block held persists', () => {
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  armMobileP1(bridge, router);
  bridge.ingestRelay({
    remoteSessionId: 'phone-p1',
    slot: 1,
    assignmentGeneration: 1,
    seq: 1,
    held: { ...EMPTY_MOBILE_HELD, block: true },
    edges: { ...EMPTY_MOBILE_EDGES, punchPressed: true },
  });
  const a = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  const b = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(a.punchPressed, true);
  assert.equal(a.block, true);
  assert.equal(b.punchPressed, false);
  assert.equal(b.block, true);
});

test('arcade keeps P2 AI with mobile P1', () => {
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'arcade' });
  router.attachMobileBridge(bridge);
  assert.ok(router.applyMobileAssignment(1, 'arc-phone', 1));
  assert.equal(router.applyMobileAssignment(2, 'arc-phone', 1), false);
  assert.equal(router.getSlotAssignment(2).source, 'keyboard');
});