import test from 'node:test';
import assert from 'node:assert/strict';
import { MobileInputBridge } from './mobileInputBridge';
import { EMPTY_MOBILE_EDGES, EMPTY_MOBILE_HELD } from './types';

test('per-controller revoke clears only affected slot', () => {
  const bridge = new MobileInputBridge();
  bridge.registerAssignment(1, 'p1-phone', 3);
  bridge.registerAssignment(2, 'p2-phone', 2);
  assert.equal(bridge.getSlotForRemoteSession('p1-phone'), 1);
  bridge.clearSlot(1, 'revoked');
  assert.equal(bridge.getSlotForRemoteSession('p1-phone'), null);
  assert.equal(bridge.getSlotForRemoteSession('p2-phone'), 2);
  const p2 = bridge.inspectSlot(2);
  assert.ok(p2);
  assert.equal(p2!.hostLive, true);
});

test('markHostDisconnected marks every occupied slot host_lost', () => {
  const bridge = new MobileInputBridge();
  const reasons: string[] = [];
  bridge.subscribe((e) => reasons.push(e.reason));
  bridge.registerAssignment(1, 'only', 1);
  bridge.ingestRelay({
    remoteSessionId: 'only',
    slot: 1,
    assignmentGeneration: 1,
    seq: 0,
    held: EMPTY_MOBILE_HELD,
    edges: EMPTY_MOBILE_EDGES,
  });
  bridge.markHostDisconnected();
  assert.deepEqual(reasons, ['host_lost']);
  assert.equal(bridge.inspectSlot(1)?.hostLive, false);
});