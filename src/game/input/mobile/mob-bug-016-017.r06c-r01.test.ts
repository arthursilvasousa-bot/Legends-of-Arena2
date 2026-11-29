import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatInputRouter } from '../combatInputRouter';
import { MobileInputBridge } from './mobileInputBridge';
import { EMPTY_MOBILE_EDGES, EMPTY_MOBILE_HELD } from './types';

test('MOB-BUG-017: second recovery clears slot recovery after reassign generation', () => {
  const bridge = new MobileInputBridge();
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
  bridge.markTransportLost(1);
  router.handleMobileBridgeEvent({ slot: 1, reason: 'transport_lost' });
  assert.equal(router.canResume(), false);

  router.applyMobileAssignment(1, 'm', 2);
  assert.equal(router.getRecoveryStatus().length, 0);
  assert.equal(router.canResume(), false);

  bridge.ingestRelay({
    remoteSessionId: 'm',
    slot: 1,
    assignmentGeneration: 2,
    seq: 0,
    held: EMPTY_MOBILE_HELD,
    edges: EMPTY_MOBILE_EDGES,
  });
  assert.equal(router.canResume(), true);
  assert.equal(router.requestResume(), true);
});

test('MOB-BUG-017: consecutive transport loss and recovery cycles', () => {
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  router.onMatchBegin();
  for (let cycle = 0; cycle < 2; cycle += 1) {
    const gen = 1 + cycle;
    router.applyMobileAssignment(1, 'm', gen);
    bridge.ingestRelay({
      remoteSessionId: 'm',
      slot: 1,
      assignmentGeneration: gen,
      seq: 0,
      held: EMPTY_MOBILE_HELD,
      edges: EMPTY_MOBILE_EDGES,
    });
    bridge.markTransportLost(1);
    router.handleMobileBridgeEvent({ slot: 1, reason: 'transport_lost' });
    assert.equal(router.canResume(), false);
    router.applyMobileAssignment(1, 'm', gen + 1);
    bridge.ingestRelay({
      remoteSessionId: 'm',
      slot: 1,
      assignmentGeneration: gen + 1,
      seq: 0,
      held: EMPTY_MOBILE_HELD,
      edges: EMPTY_MOBILE_EDGES,
    });
    assert.equal(router.canResume(), true);
    assert.equal(router.requestResume(), true);
  }
});

test('MOB-BUG-016: transport_lost tracked outside combat without auto pause flag', () => {
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  router.applyMobileAssignment(1, 'm', 1);
  assert.equal(router.isCombatActive(), false);
  bridge.markTransportLost(1);
  router.handleMobileBridgeEvent({ slot: 1, reason: 'transport_lost' });
  assert.equal(router.getRecoveryStatus().length, 1);
  assert.equal(router.isPauseRequested(), false);
});