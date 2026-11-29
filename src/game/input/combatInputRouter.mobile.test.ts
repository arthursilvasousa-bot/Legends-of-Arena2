import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatInputRouter } from './combatInputRouter';
import { MobileInputBridge } from './mobile/mobileInputBridge';
import { EMPTY_MOBILE_EDGES, EMPTY_MOBILE_HELD } from './mobile/types';

test('mobile P1 + keyboard P2 in versus', () => {
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  router.onMatchBegin();
  assert.ok(router.applyMobileAssignment(1, 'mobile-p1', 1));
  bridge.ingestRelay({
    remoteSessionId: 'mobile-p1',
    slot: 1,
    assignmentGeneration: 1,
    seq: 0,
    held: EMPTY_MOBILE_HELD,
    edges: EMPTY_MOBILE_EDGES,
  });
  bridge.ingestRelay({
    remoteSessionId: 'mobile-p1',
    slot: 1,
    assignmentGeneration: 1,
    seq: 1,
    held: { ...EMPTY_MOBILE_HELD, right: true },
    edges: { ...EMPTY_MOBILE_EDGES, kickPressed: true },
  });
  const p1 = router.buildPlayerInput(1, new Set(['KeyF']), { p1: { punchPressed: true }, p2: {} }, null);
  assert.equal(p1.kickPressed, true);
  assert.equal(p1.punchPressed, false);
  const held = new Set(['ArrowLeft']);
  const queues = { p1: {}, p2: { kickPressed: true } };
  const p2 = router.buildPlayerInput(2, held, queues, null);
  assert.equal(p2.left, true);
  assert.equal(p2.kickPressed, true);
});

test('arcade keeps P2 AI and blocks mobile P2', () => {
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'arcade' });
  router.attachMobileBridge(bridge);
  assert.equal(router.applyMobileAssignment(2, 'm', 1), false);
  assert.ok(router.applyMobileAssignment(1, 'm', 1));
  assert.equal(router.p1TouchCombatEnabled(), false);
});

test('mobile watchdog suspends bridge without combat pause (MOB-BUG-015)', () => {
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
});

test('mobile transport_lost pauses combat but preserves MOB-015 watchdog behavior', () => {
  let t = 0;
  const bridge = new MobileInputBridge({ clock: () => t });
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  router.onMatchBegin();
  router.applyMobileAssignment(1, 'm', 1);
  bridge.markTransportLost(1);
  router.handleMobileBridgeEvent({ slot: 1, reason: 'transport_lost' });
  assert.equal(router.canResume(), false);
  assert.equal(router.consumePauseRequest(), true);
  t = 600;
  bridge.runWatchdog(t);
  router.handleMobileBridgeEvent({ slot: 1, reason: 'watchdog' });
  assert.equal(router.consumePauseRequest(), false);
});

test('mobile host_lost still blocks resume and requests pause', () => {
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  router.onMatchBegin();
  router.applyMobileAssignment(1, 'm', 1);
  bridge.markHostDisconnected();
  router.handleMobileBridgeEvent({ slot: 1, reason: 'host_lost' });
  assert.equal(router.canResume(), false);
  assert.equal(router.getRecoveryStatus().length, 1);
  assert.equal(router.consumePauseRequest(), true);
});

test('special edges through bridge do not request pause', () => {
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
  bridge.ingestRelay({
    remoteSessionId: 'm',
    slot: 1,
    assignmentGeneration: 1,
    seq: 1,
    held: EMPTY_MOBILE_HELD,
    edges: { ...EMPTY_MOBILE_EDGES, special1Pressed: true, special2Pressed: true, special3Pressed: true, special4Pressed: true },
  });
  router.handleMobileBridgeEvent({ slot: 1, reason: 'suspended' });
  const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(input.special1Pressed, true);
  assert.equal(router.consumePauseRequest(), false);
  assert.equal(router.canResume(), true);
});

test('one mobile session cannot take both slots', () => {
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  assert.ok(router.applyMobileAssignment(1, 'same', 1));
  assert.equal(router.applyMobileAssignment(2, 'same', 1), false);
});

test('rapid edge preserved across two consume frames', () => {
  const bridge = new MobileInputBridge();
  const router = new CombatInputRouter({ mode: 'versus' });
  router.attachMobileBridge(bridge);
  router.onMatchBegin();
  router.applyMobileAssignment(1, 'm', 3);
  bridge.ingestRelay({
    remoteSessionId: 'm',
    slot: 1,
    assignmentGeneration: 3,
    seq: 0,
    held: EMPTY_MOBILE_HELD,
    edges: EMPTY_MOBILE_EDGES,
  });
  bridge.ingestRelay({
    remoteSessionId: 'm',
    slot: 1,
    assignmentGeneration: 3,
    seq: 1,
    held: EMPTY_MOBILE_HELD,
    edges: { ...EMPTY_MOBILE_EDGES, punchPressed: true },
  });
  const first = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  const second = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(first.punchPressed, true);
  assert.equal(second.punchPressed, false);
});